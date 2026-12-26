const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth, requireRole('owner', 'cashier'));

// GET /api/customers - List store owner's customers & khata balances
router.get('/', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT id, name, phone, email, pending_amount as pendingAmount, created_at as createdDate
      FROM customers
      WHERE user_id = ?
      ORDER BY id DESC
    `).all(req.user.storeOwnerId);
    return res.json(rows);
  } catch (err) {
    console.error('Error fetching customers:', err);
    return res.status(500).json({ error: 'Failed to fetch customers' });
  }
});

// GET /api/customers/settlements - List khata repayments
router.get('/settlements', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT id, customer_id as customerId, customer_name as customerName,
             customer_phone as customerPhone, amount, notes, created_at as date
      FROM settlements
      WHERE user_id = ?
      ORDER BY id DESC
    `).all(req.user.storeOwnerId);
    return res.json(rows);
  } catch (err) {
    console.error('Error fetching settlements:', err);
    return res.status(500).json({ error: 'Failed to fetch settlements' });
  }
});

// GET /api/customers/:id/ledger - Full Khata timeline (credit sales + repayments)
router.get('/:id/ledger', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid customer ID' });

  try {
    const ownerId = req.user.storeOwnerId;
    const customer = db.prepare('SELECT id, name, phone, email, pending_amount as pendingAmount FROM customers WHERE id = ? AND user_id = ?').get(id, ownerId);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const creditSales = db.prepare(`
      SELECT id, bill_no as refNo, total_amount as amount, created_at as date, 'credit' as type
      FROM sales
      WHERE user_id = ? AND (customer_id = ? OR (customer_phone IS NOT NULL AND customer_phone = ?)) AND payment_status = 'pending'
    `).all(ownerId, id, customer.phone || '');

    const payments = db.prepare(`
      SELECT id, 'REPAY-' || id as refNo, amount, notes, created_at as date, 'repayment' as type
      FROM settlements
      WHERE user_id = ? AND customer_id = ?
    `).all(ownerId, id);

    const ledger = [...creditSales, ...payments].sort((a, b) => new Date(b.date) - new Date(a.date));
    return res.json({ customer, ledger });
  } catch (err) {
    console.error('Error fetching ledger:', err);
    return res.status(500).json({ error: 'Failed to load customer ledger' });
  }
});

// POST /api/customers - Add customer or add pending balance
router.post('/', (req, res) => {
  const { name, phone, email, pendingAmount } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    return res.status(400).json({ error: 'Customer name is required' });
  }
  const amount = Number(pendingAmount) || 0;
  if (!Number.isFinite(amount) || amount < 0) {
    return res.status(400).json({ error: 'Pending amount must be non-negative' });
  }

  try {
    const cleanName = name.trim();
    const cleanPhone = typeof phone === 'string' ? phone.trim().slice(0, 20) : '';
    const cleanEmail = typeof email === 'string' ? email.trim().slice(0, 120) : '';

    const result = db.prepare(`
      INSERT INTO customers (user_id, name, phone, email, pending_amount)
      VALUES (?, ?, ?, ?, ?)
    `).run(req.user.storeOwnerId, cleanName, cleanPhone || null, cleanEmail || null, amount);

    const created = db.prepare(`
      SELECT id, name, phone, email, pending_amount as pendingAmount, created_at as createdDate
      FROM customers WHERE id = ?
    `).get(result.lastInsertRowid);

    return res.status(201).json(created);
  } catch (err) {
    console.error('Error adding customer:', err);
    return res.status(500).json({ error: 'Failed to add customer' });
  }
});

// PUT /api/customers/:id - Update customer details or pending balance
router.put('/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid customer ID' });
  }

  const { name, phone, email, pendingAmount } = req.body || {};
  try {
    const ownerId = req.user.storeOwnerId;
    const existing = db.prepare('SELECT * FROM customers WHERE id = ? AND user_id = ?').get(id, ownerId);
    if (!existing) return res.status(404).json({ error: 'Customer not found' });

    const nextName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 100) : existing.name;
    const nextPhone = typeof phone === 'string' ? phone.trim().slice(0, 20) : existing.phone;
    const nextEmail = typeof email === 'string' ? email.trim().slice(0, 120) : existing.email;
    const nextPending = pendingAmount !== undefined ? Number(pendingAmount) : Number(existing.pending_amount);

    if (!Number.isFinite(nextPending) || nextPending < 0) {
      return res.status(400).json({ error: 'Pending amount must be non-negative' });
    }

    db.prepare(`
      UPDATE customers
      SET name = ?, phone = ?, email = ?, pending_amount = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND user_id = ?
    `).run(nextName, nextPhone || null, nextEmail || null, nextPending, id, ownerId);

    return res.json({
      id,
      name: nextName,
      phone: nextPhone || '',
      email: nextEmail || '',
      pendingAmount: nextPending
    });
  } catch (err) {
    console.error('Error updating customer:', err);
    return res.status(500).json({ error: 'Failed to update customer' });
  }
});

// POST /api/customers/:id/settle - Record khata repayment
router.post('/:id/settle', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const amount = Number(req.body?.amount);
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 200) : '';

  if (!Number.isInteger(id) || id <= 0 || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Valid customer ID and positive repayment amount are required' });
  }

  try {
    const ownerId = req.user.storeOwnerId;
    const settleTx = db.transaction(() => {
      const cust = db.prepare('SELECT * FROM customers WHERE id = ? AND user_id = ?').get(id, ownerId);
      if (!cust) return null;

      const paid = Math.min(amount, Number(cust.pending_amount) || amount);
      const nextPending = Math.max(0, Number(cust.pending_amount || 0) - amount);

      db.prepare('UPDATE customers SET pending_amount = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
        .run(nextPending, id);

      const sRes = db.prepare(`
        INSERT INTO settlements (user_id, customer_id, customer_name, customer_phone, amount, notes)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(ownerId, id, cust.name, cust.phone || null, paid, notes || null);

      return {
        customer: {
          id: cust.id,
          name: cust.name,
          phone: cust.phone || '',
          pendingAmount: nextPending
        },
        settlement: {
          id: sRes.lastInsertRowid,
          customerId: cust.id,
          customerName: cust.name,
          customerPhone: cust.phone || '',
          amount: paid,
          date: new Date().toISOString()
        }
      };
    });

    const result = settleTx();
    if (!result) return res.status(404).json({ error: 'Customer not found' });

    return res.status(201).json(result);
  } catch (err) {
    console.error('Error recording settlement:', err);
    return res.status(500).json({ error: 'Failed to record repayment' });
  }
});

// DELETE /api/customers/:id - Owner only
router.delete('/:id', requireRole('owner'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid customer ID' });
  }

  try {
    const resDel = db.prepare('DELETE FROM customers WHERE id = ? AND user_id = ?').run(id, req.user.storeOwnerId);
    if (resDel.changes === 0) return res.status(404).json({ error: 'Customer not found' });
    return res.json({ success: true, id });
  } catch (err) {
    console.error('Error deleting customer:', err);
    return res.status(500).json({ error: 'Failed to delete customer' });
  }
});

module.exports = router;
