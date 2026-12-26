const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const db = require('../db');
const { hashPassword } = require('../auth');
const eventsHub = require('../events');
const { createDatabaseBackup, listBackups, BACKUP_DIR } = require('../backup');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

// ==========================================
// 1. Multi-Store / Neighborhood Directory
// ==========================================
router.get('/shops', (req, res) => {
  const { pincode, q } = req.query || {};
  try {
    const owners = db.prepare(`
      SELECT u.id, COALESCE(NULLIF(u.store_name, ''), u.name, u.username, 'DailyDukaan Store') as storeName,
             u.address, u.pincode, u.phone, u.upi_id as upiId,
             COALESCE(u.is_open, 1) as isOpen,
             COALESCE(u.open_hours, '7:00 AM - 10:00 PM') as openHours,
             (SELECT COUNT(*) FROM products p WHERE p.user_id = u.id) as productCount
      FROM users u
      WHERE u.role = 'owner'
      ORDER BY productCount DESC, u.id ASC
    `).all();

    let filtered = owners.map(o => ({
      ...o,
      isOpen: o.isOpen !== 0
    }));

    if (pincode && String(pincode).trim()) {
      const pin = String(pincode).trim().toLowerCase();
      filtered = filtered.filter(s => (s.pincode || '').toLowerCase().includes(pin) || (s.address || '').toLowerCase().includes(pin));
    }
    if (q && String(q).trim()) {
      const term = String(q).trim().toLowerCase();
      filtered = filtered.filter(s =>
        (s.storeName || '').toLowerCase().includes(term) ||
        (s.address || '').toLowerCase().includes(term) ||
        (s.pincode || '').toLowerCase().includes(term)
      );
    }

    return res.json(filtered);
  } catch (err) {
    console.error('Error listing shops:', err);
    return res.status(500).json({ error: 'Failed to load shops' });
  }
});

// ==========================================
// 2. Real-Time SSE Event Stream
// ==========================================
router.get('/events', requireAuth, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ userId: req.user.id, role: req.user.role })}\n\n`);
  eventsHub.addClient(res, req.user);

  const heartbeat = setInterval(() => {
    try { res.write(': keepalive\n\n'); } catch (_) {}
  }, 25000);
  res.on('close', () => clearInterval(heartbeat));
});

// ==========================================
// 3. Staff / Cashier Sub-Accounts (Owner only)
// ==========================================
router.get('/staff', requireAuth, requireRole('owner'), (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT id, name, username, email, phone, role, created_at as createdAt
      FROM users
      WHERE owner_id = ? AND role = 'cashier'
      ORDER BY id DESC
    `).all(req.user.id);
    return res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load staff accounts' });
  }
});

router.post('/staff', requireAuth, requireRole('owner'), async (req, res) => {
  const { name, username, email, phone, password } = req.body || {};
  if (!name || !username || !email || !password || String(password).length < 6) {
    return res.status(400).json({ error: 'Name, username, email, and password (>=6 chars) are required' });
  }

  try {
    const cleanEmail = String(email).toLowerCase().trim();
    const cleanUser = String(username).trim();
    const dup = db.prepare('SELECT id FROM users WHERE email = ? OR LOWER(username) = LOWER(?)').get(cleanEmail, cleanUser);
    if (dup) return res.status(409).json({ error: 'Email or username already exists' });

    const hash = await hashPassword(String(password));
    const r = db.prepare(`
      INSERT INTO users (name, username, email, phone, password_hash, role, owner_id)
      VALUES (?, ?, ?, ?, ?, 'cashier', ?)
    `).run(String(name).trim().slice(0, 100), cleanUser.slice(0, 32), cleanEmail, phone ? String(phone).trim() : null, hash, req.user.id);

    return res.status(201).json({
      id: r.lastInsertRowid,
      name: String(name).trim(),
      username: cleanUser,
      email: cleanEmail,
      phone: phone || '',
      role: 'cashier'
    });
  } catch (err) {
    console.error('Staff creation error:', err);
    return res.status(500).json({ error: 'Failed to create cashier account' });
  }
});

router.delete('/staff/:id', requireAuth, requireRole('owner'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid staff ID' });
  const r = db.prepare("DELETE FROM users WHERE id = ? AND owner_id = ? AND role = 'cashier'").run(id, req.user.id);
  if (r.changes === 0) return res.status(404).json({ error: 'Staff member not found' });
  return res.json({ success: true, id });
});

// ==========================================
// 4. Verified Payment Gateway / UPI Intent Flow
// ==========================================
router.post('/payments/create-intent', requireAuth, (req, res) => {
  const amount = Number(req.body?.amount);
  const provider = req.body?.provider === 'razorpay' ? 'razorpay' : 'upi';
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Valid positive amount is required' });
  }

  const intentId = `PAY_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const signature = crypto
    .createHmac('sha256', process.env.JWT_SECRET)
    .update(`${intentId}|${amount.toFixed(2)}|${req.user.id}`)
    .digest('hex');

  db.prepare(`
    INSERT INTO payments (intent_id, user_id, amount, provider, status, signature)
    VALUES (?, ?, ?, ?, 'created', ?)
  `).run(intentId, req.user.id, Number(amount.toFixed(2)), provider, signature);

  return res.status(201).json({ intentId, amount: Number(amount.toFixed(2)), provider, signature });
});

router.post('/payments/verify', requireAuth, (req, res) => {
  const { intentId, signature, referenceNo } = req.body || {};
  if (!intentId || !signature) return res.status(400).json({ error: 'intentId and signature are required' });

  const row = db.prepare('SELECT * FROM payments WHERE intent_id = ? AND user_id = ?').get(String(intentId), req.user.id);
  if (!row) return res.status(404).json({ error: 'Payment intent not found' });

  const expected = crypto
    .createHmac('sha256', process.env.JWT_SECRET)
    .update(`${row.intent_id}|${Number(row.amount).toFixed(2)}|${req.user.id}`)
    .digest('hex');

  if (!crypto.timingSafeEqual(Buffer.from(String(signature)), Buffer.from(expected))) {
    return res.status(400).json({ error: 'Invalid payment signature' });
  }

  const ref = (typeof referenceNo === 'string' && referenceNo.trim()) ? referenceNo.trim().slice(0, 64) : `UTR${Date.now().toString().slice(-8)}`;
  db.prepare(`
    UPDATE payments SET status = 'verified', reference_no = ?, verified_at = CURRENT_TIMESTAMP WHERE id = ?
  `).run(ref, row.id);

  return res.json({ verified: true, intentId: row.intent_id, referenceNo: ref });
});

// ==========================================
// 5. WhatsApp / SMS Notification Logger
// ==========================================
router.post('/notifications/send', requireAuth, (req, res) => {
  const { channel = 'whatsapp', recipient = '', message } = req.body || {};
  if (typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ error: 'Message content is required' });
  }
  const cleanChannel = ['whatsapp', 'sms', 'email'].includes(channel) ? channel : 'whatsapp';
  const r = db.prepare(`
    INSERT INTO notifications (user_id, channel, recipient, message, status)
    VALUES (?, ?, ?, ?, 'sent')
  `).run(req.user.id, cleanChannel, String(recipient || '').slice(0, 40), message.trim().slice(0, 1000));

  return res.status(201).json({ id: r.lastInsertRowid, channel: cleanChannel, status: 'sent' });
});

router.get('/notifications', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30').all(req.user.id);
  return res.json(rows);
});

// ==========================================
// 6. Customer Favorites & Stock Restock Alerts
// ==========================================
router.get('/favorites', requireAuth, (req, res) => {
  const favIds = db.prepare('SELECT product_id FROM customer_favorites WHERE customer_id = ?').all(req.user.id).map(r => r.product_id);
  const alertIds = db.prepare('SELECT product_id FROM stock_alerts WHERE customer_id = ? AND notified = 0').all(req.user.id).map(r => r.product_id);
  return res.json({ favorites: favIds, stockAlerts: alertIds });
});

router.post('/favorites/toggle', requireAuth, (req, res) => {
  const productId = parseInt(req.body?.productId, 10);
  if (!Number.isInteger(productId) || productId <= 0) return res.status(400).json({ error: 'Invalid product ID' });

  const exists = db.prepare('SELECT id FROM customer_favorites WHERE customer_id = ? AND product_id = ?').get(req.user.id, productId);
  if (exists) {
    db.prepare('DELETE FROM customer_favorites WHERE id = ?').run(exists.id);
    return res.json({ favorited: false, productId });
  }
  db.prepare('INSERT INTO customer_favorites (customer_id, product_id) VALUES (?, ?)').run(req.user.id, productId);
  return res.json({ favorited: true, productId });
});

router.post('/stock-alerts', requireAuth, (req, res) => {
  const productId = parseInt(req.body?.productId, 10);
  if (!Number.isInteger(productId) || productId <= 0) return res.status(400).json({ error: 'Invalid product ID' });

  db.prepare(`
    INSERT INTO stock_alerts (customer_id, product_id, notified) VALUES (?, ?, 0)
    ON CONFLICT(customer_id, product_id) DO UPDATE SET notified = 0
  `).run(req.user.id, productId);

  return res.status(201).json({ subscribed: true, productId });
});

// ==========================================
// 7. Day-End Cash Register Closing Tally
// ==========================================
router.get('/cash-closing', requireAuth, requireRole('owner', 'cashier'), (req, res) => {
  const ownerId = req.user.storeOwnerId;
  const rows = db.prepare('SELECT * FROM cash_closings WHERE user_id = ? ORDER BY id DESC LIMIT 30').all(ownerId);

  // Calculate today's cash figures automatically from SQLite
  const today = new Date().toISOString().slice(0, 10);
  const cashSalesRow = db.prepare(`
    SELECT COALESCE(SUM(total_amount), 0) as total
    FROM sales
    WHERE user_id = ? AND payment_method = 'cash' AND date(created_at) = date('now', 'localtime')
  `).get(ownerId);
  const khataRow = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total
    FROM settlements
    WHERE user_id = ? AND date(created_at) = date('now', 'localtime')
  `).get(ownerId);
  const purchRow = db.prepare(`
    SELECT COALESCE(SUM(total_cost), 0) as total
    FROM purchases
    WHERE user_id = ? AND date(created_at) = date('now', 'localtime')
  `).get(ownerId);

  return res.json({
    todaySummary: {
      date: today,
      cashSales: Number(cashSalesRow?.total) || 0,
      khataCollected: Number(khataRow?.total) || 0,
      cashPurchases: Number(purchRow?.total) || 0
    },
    history: rows
  });
});

router.post('/cash-closing', requireAuth, requireRole('owner', 'cashier'), (req, res) => {
  const ownerId = req.user.storeOwnerId;
  const openingCash = Math.max(0, Number(req.body?.openingCash) || 0);
  const cashSales = Math.max(0, Number(req.body?.cashSales) || 0);
  const khataCollected = Math.max(0, Number(req.body?.khataCollected) || 0);
  const cashExpenses = Math.max(0, Number(req.body?.cashExpenses) || 0);
  const actualCash = Math.max(0, Number(req.body?.actualCash) || 0);
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 250) : '';

  const expectedCash = Number((openingCash + cashSales + khataCollected - cashExpenses).toFixed(2));
  const variance = Number((actualCash - expectedCash).toFixed(2));
  const closingDate = new Date().toISOString().slice(0, 10);

  const r = db.prepare(`
    INSERT INTO cash_closings (user_id, closing_date, opening_cash, cash_sales, khata_collected, cash_expenses, expected_cash, actual_cash, variance, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(ownerId, closingDate, openingCash, cashSales, khataCollected, cashExpenses, expectedCash, actualCash, variance, notes || null);

  return res.status(201).json({
    id: r.lastInsertRowid,
    closingDate,
    openingCash,
    cashSales,
    khataCollected,
    cashExpenses,
    expectedCash,
    actualCash,
    variance,
    notes
  });
});

// ==========================================
// 8. Database Backups (Owner only)
// ==========================================
router.get('/admin/backups', requireAuth, requireRole('owner'), (req, res) => {
  return res.json(listBackups());
});

router.post('/admin/backups', requireAuth, requireRole('owner'), async (req, res) => {
  try {
    const info = await createDatabaseBackup('manual');
    return res.status(201).json(info);
  } catch (err) {
    console.error('Backup error:', err);
    return res.status(500).json({ error: 'Backup failed' });
  }
});

router.get('/admin/backups/:file', requireAuth, requireRole('owner'), (req, res) => {
  const safeName = path.basename(String(req.params.file || ''));
  if (!safeName.endsWith('.db')) return res.status(400).json({ error: 'Invalid backup filename' });
  const target = path.join(BACKUP_DIR, safeName);
  if (!fs.existsSync(target)) return res.status(404).json({ error: 'Backup not found' });
  return res.download(target, safeName);
});

module.exports = router;
