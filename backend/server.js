const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const authRoutes = require('./routes/auth');
const productsRoutes = require('./routes/products');
const ordersRoutes = require('./routes/orders');
const salesRoutes = require('./routes/sales');
const customersRoutes = require('./routes/customers');
const suppliersRoutes = require('./routes/suppliers');
const featuresRoutes = require('./routes/features');
const { scheduleDailyBackup } = require('./backup');
const { requireAuth } = require('./middleware/authMiddleware');

const app = express();
const PORT = process.env.PORT || 4000;

if (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'change_this_to_a_long_random_secret' || process.env.JWT_SECRET.length < 32) {
  console.error('FATAL: JWT_SECRET must be set in backend/.env to a strong secret (>= 32 chars).');
  process.exit(1);
}

app.disable('x-powered-by');

// Security headers middleware
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=()');
  next();
});

const allowedOrigins = new Set([
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`,
  ...(process.env.RENDER_EXTERNAL_URL ? [process.env.RENDER_EXTERNAL_URL.replace(/\/$/, '')] : []),
  ...String(process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean)
]);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const host = req.get('host');
  let isSameHost = false;
  if (origin && host) {
    try { isSameHost = new URL(origin).host === host; } catch (_) {}
  }
  cors({
    origin: (reqOrigin, cb) => {
      if (!reqOrigin || isSameHost || allowedOrigins.has(reqOrigin)) return cb(null, true);
      return cb(new Error('CORS origin not allowed'));
    },
    credentials: true
  })(req, res, next);
});

app.use(express.json({ limit: '4mb' }));
app.use(cookieParser());

// Auth rate limiter (25 mutating attempts per 15 mins per IP)
const authRateStore = new Map();
function authRateLimit(req, res, next) {
  if (req.method === 'GET') return next();
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxAttempts = 40;

  const entry = authRateStore.get(ip);
  if (!entry || now > entry.resetAt) {
    authRateStore.set(ip, { count: 1, resetAt: now + windowMs });
    return next();
  }
  if (entry.count >= maxAttempts) {
    return res.status(429).json({ error: 'Too many authentication attempts. Please try again later.' });
  }
  entry.count += 1;
  return next();
}

// Serve static files from the public directory
app.use(express.static(path.join(__dirname, '../public')));

// API Routes
app.use('/api/auth', authRateLimit, authRoutes);
app.use('/api/products', productsRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/customers', customersRoutes);
app.use('/api/suppliers', suppliersRoutes);
app.use('/api', featuresRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/api/profile', requireAuth, (req, res) => {
  res.json({ message: 'Protected', user: req.user });
});

// App page routes
app.get('/dashboard', (req, res) => res.sendFile(path.join(__dirname, '../public/dashboard.html')));
app.get('/customer', (req, res) => res.sendFile(path.join(__dirname, '../public/customer.html')));
app.get('/login', (req, res) => res.sendFile(path.join(__dirname, '../public/login.html')));
app.get('/signup', (req, res) => res.sendFile(path.join(__dirname, '../public/signup.html')));
app.get('/shopkeeper-login', (req, res) => res.sendFile(path.join(__dirname, '../public/shopkeeper-login.html')));
app.get('/shopkeeper-signup', (req, res) => res.sendFile(path.join(__dirname, '../public/shopkeeper-signup.html')));
app.get('/customer-login', (req, res) => res.sendFile(path.join(__dirname, '../public/customer-login.html')));
app.get('/customer-signup', (req, res) => res.sendFile(path.join(__dirname, '../public/customer-signup.html')));

// API 404 handler
app.all('/api/:any', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});
app.all('/api', (req, res) => {
  res.status(404).json({ error: 'API endpoint not specified' });
});

// Serve index.html for all other routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'), (err) => {
    if (err) res.status(404).send('Page not found');
  });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Error:', err.message);
  if (err.message === 'CORS origin not allowed') {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  res.status(500).json({ error: 'Internal Server Error' });
});

// Start daily automatic SQLite backup scheduler
scheduleDailyBackup();

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
