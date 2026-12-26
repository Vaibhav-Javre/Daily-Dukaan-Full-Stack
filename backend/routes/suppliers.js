const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth, requireRole('owner', 'cashier'));

// GET /api/suppliers - List suppliers & recent inbound purchases
router.get('/', (req, res) => {
  try {
    const ownerId = req.user.storeOwnerId;
    const suppliers = db.prepare(`
      SELECT id, name, phone, email, notes, created_at as createdAt
      FROM suppliers
      WHERE user_id = ?
      ORDER BY id DESC
    `).all(ownerId);

    const purchases = db.prepare(`
      SELECT p.id, p.supplier_id as supplierId, COALESCE(s.name, 'Direct / Cash Purchase') as supplierName,
             p.total_cost as totalCost, p.created_at as createdAt
      FROM purchases p
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      WHERE p.user_id = ?
      ORDER BY p.id DESC
      LIMIT 30
    `).all(ownerId);

    const itemsStmt = db.prepare(`
      SELECT pi.product_id as productId, COALESCE(pr.name, 'Product') as productName,
             pi.quantity, pi.unit_cost as unitCost, pi.line_total as lineTotal
      FROM purchase_items pi
      LEFT JOIN products pr ON pr.id = pi.product_id
      WHERE pi.purchase_id = ?
    `);

    const purchasesWithItems = purchases.map(p => ({
      ...p,
      items: itemsStmt.all(p.id)
    }));

    return res.json({ suppliers, purchases: purchasesWithItems });
  } catch (err) {
    console.error('Error fetching suppliers:', err);
    return res.status(500).json({ error: 'Failed to fetch suppliers' });
  }
});

// POST /api/suppliers - Owner only
router.post('/', requireRole('owner'), (req, res) => {
  const { name, phone, email, notes } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    return res.status(400).json({ error: 'Supplier name is required' });
  }

  try {
    const cleanName = name.trim();
    const cleanPhone = typeof phone === 'string' ? phone.trim().slice(0, 20) : '';
    const cleanEmail = typeof email === 'string' ? email.trim().slice(0, 120) : '';
    const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 200) : '';

    const result = db.prepare(`
      INSERT INTO suppliers (user_id, name, phone, email, notes)
      VALUES (?, ?, ?, ?, ?)
    `).run(req.user.storeOwnerId, cleanName, cleanPhone || null, cleanEmail || null, cleanNotes || null);

    return res.status(201).json({
      id: result.lastInsertRowid,
      name: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      notes: cleanNotes,
      createdAt: new Date().toISOString()
    });
  } catch (err) {
    console.error('Error adding supplier:', err);
    return res.status(500).json({ error: 'Failed to add supplier' });
  }
});

// DELETE /api/suppliers/:id - Owner only
router.delete('/:id', requireRole('owner'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid supplier ID' });
  }

  try {
    const ownerId = req.user.storeOwnerId;
    const delTx = db.transaction(() => {
      db.prepare('UPDATE purchases SET supplier_id = NULL WHERE supplier_id = ? AND user_id = ?').run(id, ownerId);
      return db.prepare('DELETE FROM suppliers WHERE id = ? AND user_id = ?').run(id, ownerId);
    });
    const resDel = delTx();
    if (resDel.changes === 0) return res.status(404).json({ error: 'Supplier not found' });
    return res.json({ success: true, id });
  } catch (err) {
    console.error('Error deleting supplier:', err);
    return res.status(500).json({ error: 'Failed to delete supplier' });
  }
});

// POST /api/suppliers/purchases - Record inbound restock purchase & increment product stock atomically
router.post('/purchases', (req, res) => {
  const { supplierId, items = [] } = req.body || {};
  if (!Array.isArray(items) || items.length === 0 || items.length > 100) {
    return res.status(400).json({ error: 'Purchase must include at least one product item' });
  }

  try {
    const ownerId = req.user.storeOwnerId;
    const purchaseTx = db.transaction(() => {
      let validSupplierId = null;
      if (supplierId) {
        const sid = parseInt(supplierId, 10);
        const sup = db.prepare('SELECT id FROM suppliers WHERE id = ? AND user_id = ?').get(sid, ownerId);
        if (!sup) throw Object.assign(new Error('Supplier not found'), { statusCode: 404 });
        validSupplierId = sup.id;
      }

      const getProd = db.prepare('SELECT id, name, cost_price FROM products WHERE id = ?');
      const incStock = db.prepare(`
        UPDATE products
        SET stock = stock + ?,
            cost_price = CASE WHEN ? > 0 THEN ? ELSE cost_price END,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `);

      let totalCost = 0;
      const verifiedItems = [];

      for (const item of items) {
        const pid = parseInt(item.productId, 10);
        const qty = Number(item.quantity);
        const unitCost = Number(item.unitCost);

        if (!Number.isInteger(pid) || pid <= 0 || !Number.isFinite(qty) || qty <= 0 || qty > 100000) {
          throw Object.assign(new Error('Invalid product or quantity'), { statusCode: 400 });
        }
        if (!Number.isFinite(unitCost) || unitCost < 0) {
          throw Object.assign(new Error('Unit cost must be non-negative'), { statusCode: 400 });
        }

        const prod = getProd.get(pid);
        if (!prod) throw Object.assign(new Error(`Product #${pid} not found`), { statusCode: 404 });

        const effectiveCost = unitCost > 0 ? unitCost : (Number(prod.cost_price) || 0);
        const lineTotal = Number((qty * effectiveCost).toFixed(2));
        totalCost += lineTotal;

        incStock.run(qty, unitCost, unitCost, pid);
        verifiedItems.push({
          productId: prod.id,
          productName: prod.name,
          quantity: qty,
          unitCost: effectiveCost,
          lineTotal
        });
      }

      const pRes = db.prepare(`
        INSERT INTO purchases (user_id, supplier_id, total_amount, total_cost)
        VALUES (?, ?, ?, ?)
      `).run(ownerId, validSupplierId, Number(totalCost.toFixed(2)), Number(totalCost.toFixed(2)));

      const purchaseId = pRes.lastInsertRowid;
      const insertItem = db.prepare(`
        INSERT INTO purchase_items (purchase_id, product_id, quantity, unit_cost, line_total)
        VALUES (?, ?, ?, ?, ?)
      `);
      const insertMove = db.prepare(`
        INSERT INTO stock_movements (user_id, product_id, type, quantity, unit_cost, reference_type, reference_id)
        VALUES (?, ?, 'purchase', ?, ?, 'purchase', ?)
      `);

      for (const vi of verifiedItems) {
        insertItem.run(purchaseId, vi.productId, vi.quantity, vi.unitCost, vi.lineTotal);
        insertMove.run(ownerId, vi.productId, vi.quantity, vi.unitCost, purchaseId);
      }

      return {
        id: purchaseId,
        supplierId: validSupplierId,
        totalCost: Number(totalCost.toFixed(2)),
        items: verifiedItems,
        createdAt: new Date().toISOString()
      };
    });

    const created = purchaseTx();
    return res.status(201).json(created);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('Error recording purchase:', err);
    return res.status(500).json({ error: 'Failed to record restock purchase' });
  }
});

module.exports = router;
