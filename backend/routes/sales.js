const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

// GET /api/sales - Owner or Cashier (profit/cost masked for cashier)
router.get('/', requireAuth, requireRole('owner', 'cashier'), (req, res) => {
  try {
    const isOwner = req.user.role === 'owner';
    const sales = db.prepare('SELECT * FROM sales WHERE user_id = ? ORDER BY id ASC').all(req.user.storeOwnerId);
    const itemsStmt = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?');

    const result = sales.map(s => {
      const items = itemsStmt.all(s.id).map(i => ({
        productId: i.product_id,
        name: i.product_name || 'Product',
        unit: i.unit || 'pcs',
        hsnCode: i.hsn_code || '',
        quantity: i.quantity,
        price: i.unit_price,
        taxRate: i.tax_rate || 0,
        taxAmount: i.tax_amount || 0,
        costPrice: isOwner ? i.unit_cost : undefined,
        total: i.line_total
      }));
      return {
        id: s.id,
        billNo: s.bill_no || String(s.id),
        customerId: s.customer_id,
        customerName: s.customer_name || 'Walk-in Customer',
        customerPhone: s.customer_phone || '',
        paymentMethod: s.payment_method || 'cash',
        paymentStatus: s.payment_status || 'paid',
        discountAmount: Number(s.discount_amount) || 0,
        totalTax: Number(s.total_tax) || 0,
        total: Number(s.total_amount) || 0,
        totalCost: isOwner ? (Number(s.total_cost) || 0) : undefined,
        totalProfit: isOwner ? (Number(s.total_profit) || 0) : undefined,
        date: s.created_at,
        items
      };
    });

    return res.json(result);
  } catch (err) {
    console.error('Error fetching sales:', err);
    return res.status(500).json({ error: 'Failed to fetch sales' });
  }
});

// POST /api/sales - Owner or Cashier: create POS sale, compute GST & profit, deduct stock, update khata
router.post('/', requireAuth, requireRole('owner', 'cashier'), (req, res) => {
  const {
    billNo,
    customerName = 'Walk-in Customer',
    customerPhone = '',
    paymentMethod = 'cash',
    paymentStatus = 'paid',
    discountAmount = 0,
    includeGst = false,
    items = []
  } = req.body || {};

  if (!Array.isArray(items) || items.length === 0 || items.length > 200) {
    return res.status(400).json({ error: 'Sale must contain at least one item' });
  }

  const ownerId = req.user.storeOwnerId;
  const cleanCustomerName = typeof customerName === 'string' && customerName.trim()
    ? customerName.trim().slice(0, 100)
    : 'Walk-in Customer';
  const cleanPhone = typeof customerPhone === 'string' ? customerPhone.trim().slice(0, 20) : '';
  const cleanMethod = ['cash', 'online', 'pay-later'].includes(paymentMethod) ? paymentMethod : 'cash';
  const cleanStatus = cleanMethod === 'pay-later' ? 'pending' : (paymentStatus === 'pending' ? 'pending' : 'paid');
  const cleanBillNo = typeof billNo === 'string' && billNo.trim()
    ? billNo.trim().slice(0, 40)
    : `BILL-${Date.now().toString().slice(-6)}`;
  const rawDiscount = Math.max(0, Number(discountAmount) || 0);

  try {
    const createSaleTx = db.transaction(() => {
      const getProd = db.prepare(`
        SELECT id, name, COALESCE(selling_price, sale_price, 0) as price,
               COALESCE(cost_price, 0) as cost, stock,
               COALESCE(tax_rate, 0) as tax_rate,
               COALESCE(unit, 'pcs') as unit,
               COALESCE(hsn_code, '') as hsn_code
        FROM products WHERE id = ?
      `);
      const decStock = db.prepare('UPDATE products SET stock = MAX(0, stock - ?) WHERE id = ?');

      let subtotal = 0;
      let totalCost = 0;
      let totalTax = 0;
      const lineItems = [];

      for (const item of items) {
        const pid = parseInt(item.productId || item.id, 10);
        const qty = Number(item.quantity);
        if (!Number.isFinite(qty) || qty <= 0 || qty > 10000) {
          throw Object.assign(new Error('Invalid item quantity'), { statusCode: 400 });
        }

        const prod = Number.isInteger(pid) && pid > 0 ? getProd.get(pid) : null;
        const unitPrice = prod ? Number(prod.price) : Math.max(0, Number(item.price) || 0);
        const unitCost = prod ? Number(prod.cost) : 0;
        const itemName = prod ? prod.name : (typeof item.name === 'string' ? item.name.slice(0, 120) : 'Product');
        const taxRate = includeGst ? (prod ? Number(prod.tax_rate) || 0 : (Number(item.taxRate) || 0)) : 0;
        const unit = prod ? (prod.unit || 'pcs') : (item.unit || 'pcs');
        const hsnCode = prod ? (prod.hsn_code || '') : '';

        if (prod) {
          decStock.run(qty, prod.id);
        }

        const baseTotal = Number((unitPrice * qty).toFixed(2));
        const taxAmount = includeGst ? Number(((baseTotal * taxRate) / 100).toFixed(2)) : 0;
        const lineTotal = Number((baseTotal + taxAmount).toFixed(2));
        const lineCost = Number((unitCost * qty).toFixed(2));
        const lineProfit = Number((baseTotal - lineCost).toFixed(2));

        subtotal += baseTotal;
        totalTax += taxAmount;
        totalCost += lineCost;

        lineItems.push({
          productId: prod ? prod.id : null,
          name: itemName,
          unit,
          hsnCode,
          quantity: qty,
          unitPrice,
          unitCost,
          taxRate,
          taxAmount,
          lineTotal,
          lineCost,
          lineProfit
        });
      }

      const grossWithTax = Number((subtotal + totalTax).toFixed(2));
      const appliedDiscount = Math.min(grossWithTax, rawDiscount);
      const netAmount = Number((grossWithTax - appliedDiscount).toFixed(2));
      const totalProfit = Number((subtotal - appliedDiscount - totalCost).toFixed(2));

      let customerId = null;
      if (cleanMethod === 'pay-later' || cleanStatus === 'pending') {
        const existingCust = cleanPhone
          ? db.prepare('SELECT id FROM customers WHERE user_id = ? AND phone = ?').get(ownerId, cleanPhone)
          : db.prepare('SELECT id FROM customers WHERE user_id = ? AND LOWER(name) = LOWER(?)').get(ownerId, cleanCustomerName);

        if (existingCust) {
          customerId = existingCust.id;
          db.prepare('UPDATE customers SET pending_amount = pending_amount + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
            .run(netAmount, customerId);
        } else {
          const custRes = db.prepare(
            'INSERT INTO customers (user_id, name, phone, pending_amount) VALUES (?, ?, ?, ?)'
          ).run(ownerId, cleanCustomerName, cleanPhone || null, netAmount);
          customerId = custRes.lastInsertRowid;
        }
      }

      const saleRes = db.prepare(`
        INSERT INTO sales (
          user_id, bill_no, customer_id, customer_name, customer_phone,
          payment_method, payment_status, discount_amount, total_tax, total_amount, total_cost, total_profit
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        ownerId,
        cleanBillNo,
        customerId,
        cleanCustomerName,
        cleanPhone || null,
        cleanMethod,
        cleanStatus,
        appliedDiscount,
        Number(totalTax.toFixed(2)),
        netAmount,
        Number(totalCost.toFixed(2)),
        totalProfit
      );

      const saleId = saleRes.lastInsertRowid;
      const insertItem = db.prepare(`
        INSERT INTO sale_items (
          sale_id, product_id, product_name, unit, hsn_code, quantity, unit_price, unit_cost,
          tax_rate, tax_amount, line_total, line_cost, line_profit
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertMove = db.prepare(`
        INSERT INTO stock_movements (user_id, product_id, type, quantity, unit_cost, unit_price, reference_type, reference_id)
        VALUES (?, ?, 'sale', ?, ?, ?, 'sale', ?)
      `);

      for (const li of lineItems) {
        insertItem.run(
          saleId, li.productId, li.name, li.unit, li.hsnCode || null, li.quantity,
          li.unitPrice, li.unitCost, li.taxRate, li.taxAmount, li.lineTotal, li.lineCost, li.lineProfit
        );
        if (li.productId) {
          insertMove.run(ownerId, li.productId, -li.quantity, li.unitCost, li.unitPrice, saleId);
        }
      }

      return {
        id: saleId,
        billNo: cleanBillNo,
        customerId,
        customerName: cleanCustomerName,
        customerPhone: cleanPhone,
        paymentMethod: cleanMethod,
        paymentStatus: cleanStatus,
        discountAmount: appliedDiscount,
        totalTax: Number(totalTax.toFixed(2)),
        total: netAmount,
        totalCost: req.user.role === 'owner' ? Number(totalCost.toFixed(2)) : undefined,
        totalProfit: req.user.role === 'owner' ? totalProfit : undefined,
        date: new Date().toISOString(),
        items: lineItems.map(li => ({
          productId: li.productId,
          name: li.name,
          unit: li.unit,
          hsnCode: li.hsnCode,
          quantity: li.quantity,
          price: li.unitPrice,
          taxRate: li.taxRate,
          taxAmount: li.taxAmount,
          total: li.lineTotal
        }))
      };
    });

    const sale = createSaleTx();
    return res.status(201).json(sale);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('Error creating sale:', err);
    return res.status(500).json({ error: 'Failed to record sale' });
  }
});

module.exports = router;
