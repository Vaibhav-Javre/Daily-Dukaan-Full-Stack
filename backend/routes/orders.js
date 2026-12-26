const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const eventsHub = require('../events');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

const ALLOWED_STATUSES = ['placed', 'confirmed', 'out_for_delivery', 'delivered', 'cancelled'];
const ALLOWED_PAYMENT_STATUSES = ['pending', 'paid'];

function formatOrderRow(row) {
  let items = [];
  try {
    items = JSON.parse(row.items_json || '[]');
  } catch (_) {
    items = [];
  }
  return {
    id: row.id,
    orderNo: row.order_no,
    shopId: row.shop_id || null,
    customerId: row.customer_id,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    deliveryAddress: row.delivery_address,
    deliveryType: row.delivery_type,
    deliverySlot: row.delivery_slot || 'ASAP (15-30 min)',
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    paymentRef: row.payment_ref || '',
    status: row.status,
    totalAmount: row.total_amount,
    items,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

// GET /api/orders - Authenticated: Owners/Cashiers see store orders; Customers see only their own orders
router.get('/', requireAuth, (req, res) => {
  try {
    let rows;
    if (req.user.role === 'owner' || req.user.role === 'cashier') {
      rows = db.prepare('SELECT * FROM orders ORDER BY id DESC').all();
    } else {
      rows = db.prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC').all(req.user.id);
    }
    return res.json(rows.map(formatOrderRow));
  } catch (err) {
    console.error('Error fetching orders:', err);
    return res.status(500).json({ error: 'Failed to fetch orders' });
  }
});

// POST /api/orders - Authenticated user places an order; verifies payment intent if online & computes prices on server
router.post('/', requireAuth, (req, res) => {
  const {
    shopId,
    customerName,
    customerPhone,
    deliveryAddress,
    deliveryType = 'delivery',
    deliverySlot = 'ASAP (15-30 min)',
    paymentMethod = 'cash',
    paymentIntentId,
    items = [],
    notes = ''
  } = req.body || {};

  const cleanName = typeof customerName === 'string' && customerName.trim()
    ? customerName.trim().slice(0, 100)
    : (req.user.name || req.user.username || 'Customer');
  const cleanPhone = typeof customerPhone === 'string' ? customerPhone.trim().slice(0, 20) : (req.user.phone || '');
  const cleanType = deliveryType === 'pickup' ? 'pickup' : 'delivery';
  const cleanSlot = typeof deliverySlot === 'string' && deliverySlot.trim() ? deliverySlot.trim().slice(0, 60) : 'ASAP (15-30 min)';
  const cleanAddress = cleanType === 'pickup'
    ? 'Self Pickup at Store'
    : (typeof deliveryAddress === 'string' ? deliveryAddress.trim().slice(0, 300) : (req.user.address || ''));
  const cleanPayment = paymentMethod === 'online' ? 'online' : 'cash';
  const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 300) : '';

  if (!Array.isArray(items) || items.length === 0 || items.length > 100) {
    return res.status(400).json({ error: 'Order must contain between 1 and 100 items.' });
  }
  if (cleanType === 'delivery' && !cleanAddress) {
    return res.status(400).json({ error: 'Delivery address is required for home delivery.' });
  }

  const orderNo = `ORD-${Date.now().toString().slice(-6)}-${crypto.randomInt(100, 999)}`;

  try {
    const placeOrderTx = db.transaction(() => {
      const getProd = db.prepare('SELECT id, user_id, name, COALESCE(selling_price, sale_price, 0) as price, stock, COALESCE(unit, \'pcs\') as unit FROM products WHERE id = ?');
      const decStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
      const insertMove = db.prepare(`
        INSERT INTO stock_movements (user_id, product_id, type, quantity, unit_price, reference_type, reference_id)
        VALUES (?, ?, 'sale', ?, ?, 'online_order', ?)
      `);

      let subtotal = 0;
      let resolvedShopId = shopId ? parseInt(shopId, 10) : null;
      const verifiedItems = [];

      for (const item of items) {
        const pid = parseInt(item.productId || item.id, 10);
        const qty = Number(item.quantity);
        if (!Number.isInteger(pid) || pid <= 0 || !Number.isFinite(qty) || qty <= 0 || qty > 1000) {
          throw Object.assign(new Error('Invalid item or quantity in cart'), { statusCode: 400 });
        }

        const prod = getProd.get(pid);
        if (!prod) {
          throw Object.assign(new Error(`Product #${pid} not found`), { statusCode: 404 });
        }
        if (prod.stock < qty) {
          throw Object.assign(new Error(`Insufficient stock for ${prod.name} (${prod.stock} left)`), { statusCode: 409 });
        }

        const updated = decStock.run(qty, pid, qty);
        if (updated.changes === 0) {
          throw Object.assign(new Error(`Insufficient stock for ${prod.name}`), { statusCode: 409 });
        }

        if (!resolvedShopId) resolvedShopId = prod.user_id;

        const unitPrice = Number(prod.price) || 0;
        const lineTotal = Number((unitPrice * qty).toFixed(2));
        subtotal += lineTotal;

        verifiedItems.push({
          productId: prod.id,
          ownerId: prod.user_id,
          name: prod.name,
          unit: prod.unit || 'pcs',
          price: unitPrice,
          quantity: qty,
          total: lineTotal
        });
      }

      const deliveryFee = (cleanType === 'pickup' || subtotal >= 199) ? 0 : 20;
      const totalAmount = Number((subtotal + deliveryFee).toFixed(2));

      // Verify payment intent if online payment was selected
      let paymentStatus = 'pending';
      let paymentRef = '';
      if (cleanPayment === 'online') {
        if (paymentIntentId) {
          const payRow = db.prepare('SELECT * FROM payments WHERE intent_id = ?').get(String(paymentIntentId));
          if (payRow && payRow.status === 'verified') {
            paymentStatus = 'paid';
            paymentRef = payRow.reference_no || payRow.intent_id;
          }
        }
      }

      const itemsJson = JSON.stringify(verifiedItems.map(({ ownerId, ...rest }) => rest));

      const result = db.prepare(`
        INSERT INTO orders (
          order_no, shop_id, customer_id, customer_name, customer_phone,
          delivery_address, delivery_type, delivery_slot, payment_method, payment_status, payment_ref,
          status, total_amount, items_json, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'placed', ?, ?, ?)
      `).run(
        orderNo,
        resolvedShopId || null,
        req.user.id,
        cleanName,
        cleanPhone || null,
        cleanAddress || null,
        cleanType,
        cleanSlot,
        cleanPayment,
        paymentStatus,
        paymentRef || null,
        totalAmount,
        itemsJson,
        cleanNotes
      );

      const orderId = result.lastInsertRowid;
      for (const vi of verifiedItems) {
        insertMove.run(vi.ownerId, vi.productId, -vi.quantity, vi.price, orderId);
      }

      return db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    });

    const row = placeOrderTx();
    const formatted = formatOrderRow(row);

    // Emit live SSE alert to shopkeepers/cashiers
    eventsHub.broadcast('new_order', formatted, (u) => u && (u.role === 'owner' || u.role === 'cashier'));

    return res.status(201).json({ success: true, order: formatted });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('Error placing order:', err);
    return res.status(500).json({ error: 'Failed to place order' });
  }
});

// PATCH /api/orders/:id/status - Shop Owner or Cashier
router.patch('/:id/status', requireAuth, requireRole('owner', 'cashier'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid order ID' });
  }

  const { status, paymentStatus } = req.body || {};
  if (status && !ALLOWED_STATUSES.includes(status)) {
    return res.status(400).json({ error: 'Invalid order status' });
  }
  if (paymentStatus && !ALLOWED_PAYMENT_STATUSES.includes(paymentStatus)) {
    return res.status(400).json({ error: 'Invalid payment status' });
  }

  try {
    const updateTx = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
      if (!existing) return null;

      if (status === 'cancelled' && existing.status !== 'cancelled') {
        let items = [];
        try { items = JSON.parse(existing.items_json || '[]'); } catch (_) { items = []; }
        const restoreStock = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
        for (const item of items) {
          const pid = parseInt(item.productId || item.id, 10);
          const qty = Number(item.quantity);
          if (Number.isInteger(pid) && pid > 0 && Number.isFinite(qty) && qty > 0) {
            restoreStock.run(qty, pid);
          }
        }
      }

      db.prepare(`
        UPDATE orders
        SET status = COALESCE(?, status),
            payment_status = COALESCE(?, payment_status),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(status || null, paymentStatus || null, id);

      return db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    });

    const updated = updateTx();
    if (!updated) return res.status(404).json({ error: 'Order not found' });

    const formatted = formatOrderRow(updated);
    eventsHub.broadcast('order_updated', formatted, (u) => u && (u.id === formatted.customerId || u.role === 'owner' || u.role === 'cashier'));

    return res.json({ success: true, order: formatted });
  } catch (err) {
    console.error('Error updating order:', err);
    return res.status(500).json({ error: 'Failed to update order status' });
  }
});

module.exports = router;
