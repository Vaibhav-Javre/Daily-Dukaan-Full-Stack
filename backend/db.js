const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

const dbPath = path.join(__dirname, 'app.db');
const db = new Database(dbPath);

// Enable WAL mode & foreign keys for data integrity and concurrency
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Apply schema on startup
const schemaPath = path.join(__dirname, 'schema.sql');
if (fs.existsSync(schemaPath)) {
  const schema = fs.readFileSync(schemaPath, 'utf-8');
  db.exec(schema);
}

// Helper to safely add missing columns to existing SQLite tables
function ensureColumns(table, columnDefs) {
  try {
    const existing = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
    for (const [col, def] of Object.entries(columnDefs)) {
      if (!existing.includes(col)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
      }
    }
  } catch (e) {
    console.warn(`Migration note (${table}):`, e.message);
  }
}

ensureColumns('users', {
  username: 'TEXT UNIQUE',
  role: "TEXT DEFAULT 'owner'",
  owner_id: 'INTEGER',
  phone: 'TEXT',
  store_name: 'TEXT',
  address: 'TEXT',
  pincode: 'TEXT',
  upi_id: 'TEXT',
  gstin: 'TEXT',
  is_open: 'INTEGER DEFAULT 1',
  open_hours: "TEXT DEFAULT '7:00 AM - 10:00 PM'"
});

ensureColumns('products', {
  category: "TEXT DEFAULT 'General'",
  photo: "TEXT DEFAULT 'images/logo3.png'",
  stock: 'REAL DEFAULT 0',
  selling_price: 'REAL DEFAULT 0',
  unit: "TEXT DEFAULT 'pcs'",
  hsn_code: 'TEXT',
  batch_no: 'TEXT',
  expiry_date: 'TEXT'
});

ensureColumns('customers', {
  pending_amount: 'REAL NOT NULL DEFAULT 0',
  updated_at: 'DATETIME DEFAULT CURRENT_TIMESTAMP'
});

ensureColumns('sales', {
  bill_no: 'TEXT',
  customer_name: 'TEXT',
  customer_phone: 'TEXT',
  payment_method: "TEXT DEFAULT 'cash'",
  payment_status: "TEXT DEFAULT 'paid'",
  discount_amount: 'REAL NOT NULL DEFAULT 0'
});

ensureColumns('sale_items', {
  product_name: 'TEXT',
  unit: "TEXT DEFAULT 'pcs'",
  hsn_code: 'TEXT',
  tax_amount: 'REAL NOT NULL DEFAULT 0'
});

ensureColumns('suppliers', {
  notes: 'TEXT'
});

ensureColumns('orders', {
  shop_id: 'INTEGER',
  delivery_slot: "TEXT DEFAULT 'ASAP (15-30 min)'",
  payment_ref: 'TEXT'
});

// Ensure all extended feature tables exist
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      customer_id INTEGER,
      customer_name TEXT NOT NULL,
      customer_phone TEXT,
      amount REAL NOT NULL DEFAULT 0,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id),
      FOREIGN KEY(customer_id) REFERENCES customers(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      intent_id TEXT UNIQUE NOT NULL,
      user_id INTEGER,
      amount REAL NOT NULL DEFAULT 0,
      provider TEXT DEFAULT 'upi',
      status TEXT DEFAULT 'created', -- created | verified | failed
      signature TEXT,
      reference_no TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      verified_at DATETIME
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      channel TEXT DEFAULT 'whatsapp',
      recipient TEXT,
      message TEXT NOT NULL,
      status TEXT DEFAULT 'logged',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS customer_favorites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(customer_id, product_id),
      FOREIGN KEY(customer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS stock_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      notified INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(customer_id, product_id),
      FOREIGN KEY(customer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cash_closings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      closing_date TEXT NOT NULL,
      opening_cash REAL NOT NULL DEFAULT 0,
      cash_sales REAL NOT NULL DEFAULT 0,
      khata_collected REAL NOT NULL DEFAULT 0,
      cash_expenses REAL NOT NULL DEFAULT 0,
      expected_cash REAL NOT NULL DEFAULT 0,
      actual_cash REAL NOT NULL DEFAULT 0,
      variance REAL NOT NULL DEFAULT 0,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_settlements_user ON settlements(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_shop ON orders(shop_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
    CREATE INDEX IF NOT EXISTS idx_cash_closings_user ON cash_closings(user_id, closing_date);
  `);
} catch (e) {
  console.warn('Extended tables creation note:', e.message);
}

// Normalize legacy product photo paths to images/ folder
try {
  db.exec(`
    UPDATE products
    SET photo = 'images/' || photo
    WHERE photo IS NOT NULL
      AND photo != ''
      AND photo NOT LIKE 'images/%'
      AND photo NOT LIKE 'uploads/%'
      AND photo NOT LIKE 'http%'
      AND photo NOT LIKE 'data:%'
      AND photo NOT LIKE '/%'
  `);
} catch (e) {
  console.warn('Product photo normalization note:', e.message);
}

module.exports = db;
