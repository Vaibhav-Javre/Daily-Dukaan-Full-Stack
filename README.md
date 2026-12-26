# DailyDukaan — Smart Neighborhood Store & Kirana Management System

**DailyDukaan** is a full-stack web & PWA platform designed to digitize local kirana stores and small retail shops. It connects **Shopkeepers (Owners & Cashiers)** with **Neighborhood Customers** through a unified POS/inventory dashboard and an online storefront, with multi-language support (**English, Hindi, Marathi**) and one-click **Demo Login**.

---

## Problem Statement

Local kirana stores and small retailers often rely on manual notebooks and phone calls to track inventory, calculate bills, manage customer credit (*Khata / Udhaar*), and process local orders—resulting in billing errors, stockouts, expired goods, uncollected dues, and limited online visibility.

## Solution

DailyDukaan provides an all-in-one digital system for:
- Fast POS billing with barcode/SKU scanning, decimal units, GST (CGST/SGST), and thermal receipt printing
- Real-time inventory tracking with low-stock and expiry alerts
- Digital *Khata* (Pay Later) ledger with WhatsApp payment reminders
- Online customer storefront with neighborhood store filtering, delivery slots, favorites, and live order updates

---

## Key Features

### Shopkeeper Portal (`dashboard.html`)
- **POS & Billing**: Hardware/camera barcode scan, decimal-unit billing (`kg`, `g`, `L`, `ml`, `pcs`, `pack`), itemized GST (CGST/SGST), Hold/Resume bills, WhatsApp bill share, and 58mm thermal receipt / A4 print
- **Inventory Management**: SKU/barcode, HSN code, batch number, expiry date alerts, image uploads (`public/uploads/`), AI/OCR scanner (`product-scanner.html`), quick restock, and CSV export
- **Khata (Pay Later) Ledger**: Customer credit history, repayments, and one-click WhatsApp *Udhaar* reminders
- **Suppliers & Restock**: Track wholesale suppliers and inbound restock purchases
- **Analytics & Accounting**: Profit & Loss, GSTR-1 CSV export, Daily Cash Register closing tally
- **Role-Based Staff Access**: Owner accounts can create **Cashier** logins (cashiers can bill, manage orders, and restock, without access to wholesale cost prices, profit margins, deletion, or backups)
- **Settings & Backups**: Store open/closed status & hours, automated daily SQLite backups (`backend/backups/`)

### Customer Storefront (`customer.html`)
- Multi-store neighborhood directory with pincode/area search and open/closed indicator
- **My Essentials** favorites and **Notify Me** out-of-stock alerts
- Cart drawer, delivery slots, cash or signed UPI online payment verification
- Real-time order status updates and stock restock alerts via Server-Sent Events (SSE)

### Demo Login
One-click demo buttons are available on both login pages (powered by `POST /api/auth/demo-login`):
- **Shopkeeper**: `demo.owner@dailydukaan.local` (`demo_owner`)
- **Customer**: `demo.customer@dailydukaan.local` (`demo_customer`)

---

## Architecture

```text
[ Browser / PWA (Owner, Cashier, Customer) ]
        │  REST API (JWT + HttpOnly Cookie) & SSE (/api/events)
        ▼
[ Node.js + Express Server (backend/server.js) ]
        ├── Auth & RBAC Middleware (owner / cashier / customer)
        ├── Route Modules (auth, products, sales, orders, customers, suppliers, features)
        ├── Static Assets & Uploads (public/, public/uploads/)
        └── SQLite DB (better-sqlite3) + Daily Backups
```

## Tech Stack

- **Frontend**: HTML5, CSS3, Vanilla JavaScript, Font Awesome, Tesseract.js (OCR), PWA (`manifest.json`, `sw.js`)
- **Backend**: Node.js, Express.js (`^4.21.2`)
- **Database**: SQLite (`better-sqlite3` `^12.4.1`)
- **Auth & Security**: `bcrypt`, `jsonwebtoken`, `cookie-parser` (`HttpOnly` cookies), `dotenv`, `cors`, RBAC middleware
- **Real-Time & Extras**: Server-Sent Events (SSE), `nodemailer`, WhatsApp deep-links, CSV/GSTR-1 export

---

## Project Structure

```text
├── backend/
│   ├── middleware/
│   │   └── authMiddleware.js   # JWT & cookie auth + RBAC + SSE query token
│   ├── routes/
│   │   ├── auth.js             # Signup, login, demo-login, profile
│   │   ├── products.js         # Catalog CRUD, uploads, shop filtering
│   │   ├── sales.js            # POS billing, GST, decimal quantities
│   │   ├── orders.js           # Customer orders & live SSE updates
│   │   ├── customers.js        # Khata customers & ledger timeline
│   │   ├── suppliers.js        # Suppliers & restock purchases
│   │   └── features.js         # Shops, staff, payments, favorites, alerts, tally, backups
│   ├── auth.js                 # Password hashing & JWT helpers
│   ├── backup.js               # Automated SQLite snapshot backups
│   ├── db.js                   # SQLite connection & schema migrations
│   ├── events.js               # SSE real-time hub
│   ├── mailer.js               # Nodemailer helper
│   ├── schema.sql              # Database schema reference
│   └── server.js               # Express entry point
├── public/
│   ├── css/                    # Stylesheets
│   ├── images/                 # Product & brand images
│   ├── js/                     # Frontend modules (navigation, dataManager, AddProduct, translations, scanner)
│   ├── uploads/                # Uploaded product images (runtime)
│   ├── index.html              # Landing page
│   ├── dashboard.html          # Shopkeeper POS & dashboard
│   ├── customer.html           # Customer storefront
│   ├── shopkeeper-login.html   # Shopkeeper login (+ Demo Login)
│   ├── shopkeeper-signup.html  # Shopkeeper registration
│   ├── customer-login.html     # Customer login (+ Demo Login)
│   ├── customer-signup.html    # Customer registration
│   ├── login.html / signup.html
│   ├── product-scanner.html    # Camera / OCR scanner
│   ├── language.html           # Language picker (EN / HI / MR)
│   ├── manifest.json           # PWA manifest
│   └── sw.js                   # Service worker
├── .gitignore
└── package.json
```

---

## Getting Started (Local)

### Prerequisites
- Node.js 18+

### Installation & Run
```bash
git clone https://github.com/Vaibhav-Javre/Daily-Dukaan-Full-Stack.git
cd Daily-Dukaan-Full-Stack
npm install
```

Create `backend/.env`:
```env
JWT_SECRET=your_strong_random_secret_here
PORT=4000
NODE_ENV=development
```

Start the server:
```bash
npm start
```

For auto-reload during development:
```bash
npm run dev
```

Open `http://localhost:4000` in your browser.

---

## Deployment (Render)

1. Push the repository to GitHub (`.gitignore` excludes `node_modules/`, `backend/.env`, `backend/app.db*`, `backend/backups/`, and `public/uploads/`).
2. Create a new **Web Service** on [Render](https://render.com):
   - **Root Directory**: *(leave blank)*
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
3. Add **Environment Variables**:
   - `JWT_SECRET`: *(click Generate)*
   - `NODE_ENV`: `production`
4. **Compute**: Free tier works for demos; for persistent SQLite data and uploads in production, use a paid plan with a **Persistent Disk** (or deploy to Railway, Fly.io, or a VPS with `pm2`).

---

## License

ISC
