const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../db');
const eventsHub = require('../events');
const { requireAuth, optionalAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();
const UPLOAD_DIR = path.join(__dirname, '../../public/uploads');
const ALLOWED_UNITS = new Set(['pcs', 'kg', 'g', 'L', 'ml', 'pack']);

function sanitizePhoto(photo) {
  if (typeof photo !== 'string') return 'images/logo3.png';
  const trimmed = photo.trim();
  if (!trimmed) return 'images/logo3.png';
  if (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('images/') ||
    trimmed.startsWith('uploads/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  ) {
    return trimmed;
  }
  if (/^[a-zA-Z0-9_.-]+\.(png|jpg|jpeg|webp|gif)$/i.test(trimmed)) {
    return `images/${trimmed}`;
  }
  return 'images/logo3.png';
}

// Save base64 data:image/* directly to public/uploads/ to avoid bloating SQLite
function saveDataUrlIfNeeded(photoStr) {
  if (typeof photoStr !== 'string' || !photoStr.startsWith('data:image/')) {
    return sanitizePhoto(photoStr);
  }
  const m = photoStr.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) return 'images/logo3.png';
  const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 2 * 1024 * 1024) {
    throw Object.assign(new Error('Image exceeds 2MB size limit'), { statusCode: 400 });
  }
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
  const fileName = `prod-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, fileName), buf);
  return `uploads/${fileName}`;
}

// Seed initial products if table is empty
function seedProductsIfEmpty() {
  try {
    const count = db.prepare('SELECT COUNT(*) as count FROM products').get().count;
    if (count === 0) {
      const defaultProducts = [
        { name: 'Parle-G Glucose Biscuits', category: 'Snacks', sellingPrice: 20, costPrice: 16, stock: 50, photo: 'images/biscuit.jpg', sku: '890171911001', unit: 'pack', taxRate: 18, hsnCode: '1905' },
        { name: 'Aashirvaad Shudh Chakki Atta 5kg', category: 'Grains & Pulses', sellingPrice: 245, costPrice: 215, stock: 40, photo: 'images/Flour.jpeg', sku: '890172512002', unit: 'pack', taxRate: 5, hsnCode: '1101' },
        { name: 'Fortune Sunlite Sunflower Oil 1L', category: 'Oils', sellingPrice: 145, costPrice: 128, stock: 35, photo: 'images/oils.jpg', sku: '890131413003', unit: 'L', taxRate: 5, hsnCode: '1512' },
        { name: 'India Gate Basmati Rice 1kg', category: 'Grains & Pulses', sellingPrice: 120, costPrice: 98, stock: 45, photo: 'images/rice.jpg', sku: '890159514004', unit: 'kg', taxRate: 5, hsnCode: '1006' },
        { name: 'Tata Salt Vacuum Evaporated 1kg', category: 'Daily Use Products', sellingPrice: 28, costPrice: 22, stock: 60, photo: 'images/salt.jpg', sku: '890404395005', unit: 'kg', taxRate: 0, hsnCode: '2501' },
        { name: 'Red Label Natural Care Tea 250g', category: 'Beverages', sellingPrice: 140, costPrice: 115, stock: 30, photo: 'images/Tea.jpg', sku: '890103066006', unit: 'pack', taxRate: 5, hsnCode: '0902' },
        { name: 'Colgate Strong Teeth Toothpaste 150g', category: 'Personal Care', sellingPrice: 65, costPrice: 52, stock: 30, photo: 'images/colgate.webp', sku: '890131407007', unit: 'pcs', taxRate: 18, hsnCode: '3306' },
        { name: 'Vim Dishwash Gel Lemon 500ml', category: 'Cleaning Supplies', sellingPrice: 110, costPrice: 90, stock: 25, photo: 'images/Dish.jpeg', sku: '890103078008', unit: 'pcs', taxRate: 18, hsnCode: '3402' },
        { name: 'Clinic Plus Strong & Long Shampoo 340ml', category: 'Personal Care', sellingPrice: 180, costPrice: 150, stock: 20, photo: 'images/shampoo.webp', sku: '890103089009', unit: 'pcs', taxRate: 18, hsnCode: '3305' },
        { name: 'Premium Pure Refined Sugar 1kg', category: 'Daily Use Products', sellingPrice: 48, costPrice: 40, stock: 50, photo: 'images/sugar.jpg', sku: '890123450010', unit: 'kg', taxRate: 5, hsnCode: '1701' }
      ];

      let ownerRow = db.prepare("SELECT id FROM users WHERE role = 'owner' ORDER BY id ASC LIMIT 1").get();
      if (!ownerRow) {
        const bcrypt = require('bcrypt');
        const placeholderHash = bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10);
        const ins = db.prepare(`
          INSERT OR IGNORE INTO users (email, password_hash, name, username, role, phone, store_name, address, pincode, upi_id, gstin)
          VALUES (?, ?, ?, ?, 'owner', ?, ?, ?, ?, ?, ?)
        `).run(
          'demo.owner@dailydukaan.local',
          placeholderHash,
          'Demo Shopkeeper',
          'demo_owner',
          '9876543200',
          'DailyDukaan Demo Store',
          'Shop 1, Market Road, City Center',
          '411001',
          'demo@upi',
          '27DEMOD1234F1Z5'
        );
        ownerRow = ins.lastInsertRowid
          ? { id: ins.lastInsertRowid }
          : db.prepare("SELECT id FROM users WHERE email = 'demo.owner@dailydukaan.local'").get();
      }
      const ownerId = ownerRow ? ownerRow.id : db.prepare('SELECT id FROM users ORDER BY id ASC LIMIT 1').get()?.id;
      if (!ownerId) return;

      const stmt = db.prepare(`
        INSERT INTO products (user_id, sku, name, category, sale_price, selling_price, cost_price, stock, photo, unit, tax_rate, hsn_code)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const p of defaultProducts) {
        stmt.run(ownerId, p.sku, p.name, p.category, p.sellingPrice, p.sellingPrice, p.costPrice, p.stock, p.photo, p.unit, p.taxRate, p.hsnCode);
      }
      console.log('Seeded default grocery products into database.');
    }
  } catch (err) {
    console.warn('Seeding note:', err.message);
  }
}

seedProductsIfEmpty();

// POST /api/products/upload - Upload image file to public/uploads/ (owner/cashier)
router.post('/upload', requireAuth, requireRole('owner', 'cashier'), (req, res) => {
  const { dataUrl } = req.body || {};
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return res.status(400).json({ error: 'Valid base64 image dataUrl is required' });
  }
  try {
    const savedPath = saveDataUrlIfNeeded(dataUrl);
    return res.status(201).json({ path: savedPath });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ error: err.message || 'Upload failed' });
  }
});

// GET /api/products - Public catalog or shop-filtered catalog
router.get('/', optionalAuth, (req, res) => {
  try {
    const isOwner = req.user && req.user.role === 'owner';
    const shopId = req.query.shopId ? parseInt(req.query.shopId, 10) : null;

    let sql = `
      SELECT p.id, p.user_id as shopId, p.sku, p.name, p.category,
             COALESCE(p.selling_price, p.sale_price, 0) as sellingPrice,
             COALESCE(p.cost_price, 0) as costPrice,
             COALESCE(p.stock, 0) as stock,
             COALESCE(p.photo, 'images/logo3.png') as photo,
             COALESCE(p.unit, 'pcs') as unit,
             COALESCE(p.tax_rate, 0) as taxRate,
             COALESCE(p.hsn_code, '') as hsnCode,
             COALESCE(p.batch_no, '') as batchNo,
             COALESCE(p.expiry_date, '') as expiryDate
      FROM products p
    `;
    const params = [];
    if (Number.isInteger(shopId) && shopId > 0) {
      sql += ' WHERE p.user_id = ? ';
      params.push(shopId);
    }
    sql += ' ORDER BY p.id ASC ';

    const rows = db.prepare(sql).all(...params);

    const sanitized = rows.map(r => {
      const out = {
        id: r.id,
        shopId: r.shopId,
        sku: r.sku || '',
        name: r.name,
        category: r.category,
        sellingPrice: Number(r.sellingPrice) || 0,
        stock: Number(r.stock) || 0,
        photo: sanitizePhoto(r.photo),
        unit: r.unit || 'pcs',
        taxRate: Number(r.taxRate) || 0,
        hsnCode: r.hsnCode || '',
        batchNo: r.batchNo || '',
        expiryDate: r.expiryDate || ''
      };
      if (isOwner) out.costPrice = Number(r.costPrice) || 0;
      return out;
    });

    return res.json(sanitized);
  } catch (err) {
    console.error('Error fetching products:', err);
    return res.status(500).json({ error: 'Failed to fetch products' });
  }
});

// POST /api/products - Owner or Cashier
router.post('/', requireAuth, requireRole('owner', 'cashier'), (req, res) => {
  const { name, category, sellingPrice, costPrice, stock, photo, image, sku, unit, taxRate, hsnCode, batchNo, expiryDate } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
    return res.status(400).json({ error: 'Valid product name (1-120 chars) is required' });
  }

  const sp = Number(sellingPrice);
  const cp = Number(costPrice);
  const st = Number(stock);
  const tx = Number(taxRate) || 0;

  if (!Number.isFinite(sp) || sp < 0 || !Number.isFinite(cp) || cp < 0 || !Number.isFinite(st) || st < 0 || !Number.isFinite(tx) || tx < 0 || tx > 28) {
    return res.status(400).json({ error: 'Prices, stock, and tax rate must be valid non-negative numbers' });
  }

  try {
    const cat = typeof category === 'string' && category.trim() ? category.trim().slice(0, 60) : 'General';
    const pic = saveDataUrlIfNeeded(photo || image);
    const cleanSku = typeof sku === 'string' && sku.trim() ? sku.trim().slice(0, 64) : null;
    const cleanUnit = ALLOWED_UNITS.has(unit) ? unit : 'pcs';
    const cleanHsn = typeof hsnCode === 'string' ? hsnCode.trim().slice(0, 16) : '';
    const cleanBatch = typeof batchNo === 'string' ? batchNo.trim().slice(0, 40) : '';
    const cleanExpiry = typeof expiryDate === 'string' ? expiryDate.trim().slice(0, 20) : '';

    const result = db.prepare(`
      INSERT INTO products (user_id, sku, name, category, sale_price, selling_price, cost_price, stock, photo, unit, tax_rate, hsn_code, batch_no, expiry_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(req.user.storeOwnerId, cleanSku, name.trim(), cat, sp, sp, cp, st, pic, cleanUnit, tx, cleanHsn || null, cleanBatch || null, cleanExpiry || null);

    const created = {
      id: result.lastInsertRowid,
      shopId: req.user.storeOwnerId,
      sku: cleanSku || '',
      name: name.trim(),
      category: cat,
      sellingPrice: sp,
      costPrice: req.user.role === 'owner' ? cp : undefined,
      stock: st,
      photo: pic,
      unit: cleanUnit,
      taxRate: tx,
      hsnCode: cleanHsn,
      batchNo: cleanBatch,
      expiryDate: cleanExpiry
    };

    return res.status(201).json(created);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('Error adding product:', err);
    return res.status(500).json({ error: 'Failed to add product' });
  }
});

// PUT /api/products/:id - Owner or Cashier (stock restock allowed for cashier)
router.put('/:id', requireAuth, requireRole('owner', 'cashier'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid product ID' });
  }

  const { name, category, sellingPrice, costPrice, stock, photo, image, sku, unit, taxRate, hsnCode, batchNo, expiryDate } = req.body || {};

  try {
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Product not found' });

    const nextName = (typeof name === 'string' && name.trim()) ? name.trim().slice(0, 120) : existing.name;
    const nextCat = (typeof category === 'string' && category.trim()) ? category.trim().slice(0, 60) : existing.category;
    const sp = sellingPrice !== undefined ? Number(sellingPrice) : Number(existing.selling_price ?? existing.sale_price ?? 0);
    const cp = (req.user.role === 'owner' && costPrice !== undefined) ? Number(costPrice) : Number(existing.cost_price ?? 0);
    const st = stock !== undefined ? Number(stock) : Number(existing.stock ?? 0);
    const pic = (photo || image) ? saveDataUrlIfNeeded(photo || image) : existing.photo;
    const nextSku = sku !== undefined ? (typeof sku === 'string' && sku.trim() ? sku.trim().slice(0, 64) : null) : existing.sku;
    const nextUnit = unit !== undefined ? (ALLOWED_UNITS.has(unit) ? unit : existing.unit || 'pcs') : (existing.unit || 'pcs');
    const nextTax = taxRate !== undefined ? Number(taxRate) : Number(existing.tax_rate || 0);
    const nextHsn = hsnCode !== undefined ? String(hsnCode || '').trim().slice(0, 16) : existing.hsn_code;
    const nextBatch = batchNo !== undefined ? String(batchNo || '').trim().slice(0, 40) : existing.batch_no;
    const nextExpiry = expiryDate !== undefined ? String(expiryDate || '').trim().slice(0, 20) : existing.expiry_date;

    if (!Number.isFinite(sp) || sp < 0 || !Number.isFinite(cp) || cp < 0 || !Number.isFinite(st) || st < 0 || !Number.isFinite(nextTax) || nextTax < 0) {
      return res.status(400).json({ error: 'Prices, stock, and tax rate must be valid non-negative numbers' });
    }

    db.prepare(`
      UPDATE products
      SET sku = ?,
          name = ?,
          category = ?,
          sale_price = ?,
          selling_price = ?,
          cost_price = ?,
          stock = ?,
          photo = ?,
          unit = ?,
          tax_rate = ?,
          hsn_code = ?,
          batch_no = ?,
          expiry_date = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextSku, nextName, nextCat, sp, sp, cp, st, pic, nextUnit, nextTax, nextHsn || null, nextBatch || null, nextExpiry || null, id);

    // If restocked from 0 -> >0, notify any subscribed customers
    if ((Number(existing.stock) || 0) <= 0 && st > 0) {
      try {
        const alerts = db.prepare('SELECT customer_id FROM stock_alerts WHERE product_id = ? AND notified = 0').all(id);
        if (alerts.length > 0) {
          db.prepare('UPDATE stock_alerts SET notified = 1 WHERE product_id = ?').run(id);
          const customerIds = new Set(alerts.map(a => a.customer_id));
          eventsHub.broadcast('stock_restocked', { productId: id, name: nextName, stock: st }, (u) => customerIds.has(u.id));
        }
      } catch (_) {}
    }

    return res.json({
      id,
      shopId: existing.user_id,
      sku: nextSku || '',
      name: nextName,
      category: nextCat,
      sellingPrice: sp,
      costPrice: req.user.role === 'owner' ? cp : undefined,
      stock: st,
      photo: pic,
      unit: nextUnit,
      taxRate: nextTax,
      hsnCode: nextHsn || '',
      batchNo: nextBatch || '',
      expiryDate: nextExpiry || ''
    });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('Error updating product:', err);
    return res.status(500).json({ error: 'Failed to update product' });
  }
});

// DELETE /api/products/:id - Owner only
router.delete('/:id', requireAuth, requireRole('owner'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid product ID' });
  }

  try {
    const existing = db.prepare('SELECT id FROM products WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Product not found' });

    const delTx = db.transaction((prodId) => {
      db.prepare('DELETE FROM stock_movements WHERE product_id = ?').run(prodId);
      db.prepare('DELETE FROM purchase_items WHERE product_id = ?').run(prodId);
      db.prepare('DELETE FROM products WHERE id = ?').run(prodId);
    });
    delTx(id);

    return res.json({ success: true, id });
  } catch (err) {
    console.error('Error deleting product:', err);
    return res.status(500).json({ error: 'Failed to delete product' });
  }
});

module.exports = router;
