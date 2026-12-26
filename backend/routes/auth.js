const express = require('express');
const db = require('../db');
const { hashPassword, verifyPassword, signToken } = require('../auth');
const bcrypt = require('bcrypt');
const { sendMail } = require('../mailer');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,32}$/;

function setAuthCookie(res, token) {
  res.cookie('auth_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/'
  });
}

// POST /api/auth/signup
router.post('/signup', async (req, res) => {
  const { email, password, name, username, role, phone, storeName, address, pincode, gstin } = req.body || {};
  const cleanEmail = typeof email === 'string' ? email.toLowerCase().trim() : '';
  const cleanPassword = typeof password === 'string' ? password : '';
  const cleanUsername = typeof username === 'string' ? username.trim() : '';

  if (!cleanEmail || !EMAIL_RE.test(cleanEmail) || cleanEmail.length > 120) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }
  if (cleanPassword.length < 6 || cleanPassword.length > 128) {
    return res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
  }
  if (cleanUsername && !USERNAME_RE.test(cleanUsername)) {
    return res.status(400).json({ error: 'Username must be 3-32 characters (letters, numbers, _, ., -).' });
  }

  const assignedRole = (role === 'customer' || role === 'owner') ? role : 'customer';

  try {
    const existingByEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existingByEmail) return res.status(409).json({ error: 'Email already registered' });

    if (cleanUsername) {
      const existingByUsername = db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)').get(cleanUsername);
      if (existingByUsername) return res.status(409).json({ error: 'Username already taken' });
    }

    const password_hash = await hashPassword(cleanPassword);
    const cleanName = typeof name === 'string' ? name.trim().slice(0, 100) : null;
    const cleanPhone = typeof phone === 'string' ? phone.trim().slice(0, 20) : null;
    const cleanStoreName = typeof storeName === 'string' ? storeName.trim().slice(0, 120) : null;
    const cleanAddress = typeof address === 'string' ? address.trim().slice(0, 300) : null;
    const cleanPincode = typeof pincode === 'string' ? pincode.trim().slice(0, 12) : null;
    const cleanGstin = typeof gstin === 'string' ? gstin.trim().toUpperCase().slice(0, 20) : null;

    const result = db.prepare(
      'INSERT INTO users (email, password_hash, name, username, role, phone, store_name, address, pincode, gstin) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      cleanEmail,
      password_hash,
      cleanName || null,
      cleanUsername || null,
      assignedRole,
      cleanPhone || null,
      cleanStoreName || null,
      cleanAddress || null,
      cleanPincode || null,
      cleanGstin || null
    );

    const newId = result.lastInsertRowid;
    const token = signToken(
      { id: newId, email: cleanEmail, username: cleanUsername || null, role: assignedRole },
      process.env.JWT_SECRET,
      '7d'
    );
    setAuthCookie(res, token);

    return res.status(201).json({
      token,
      user: {
        id: newId,
        storeOwnerId: newId,
        email: cleanEmail,
        name: cleanName || null,
        username: cleanUsername || null,
        role: assignedRole,
        phone: cleanPhone || '',
        storeName: cleanStoreName || '',
        address: cleanAddress || '',
        pincode: cleanPincode || '',
        gstin: cleanGstin || '',
        upiId: '',
        isOpen: true,
        openHours: '7:00 AM - 10:00 PM'
      }
    });
  } catch (e) {
    console.error('Signup error:', e);
    return res.status(500).json({ error: 'Unable to create account. Please try again.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { email, username, identifier, password, role } = req.body || {};
  if (typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Password is required' });
  }
  const loginId = (username || identifier || email || '').toString().trim();
  if (!loginId || loginId.length > 120) {
    return res.status(400).json({ error: 'Username or email is required' });
  }

  try {
    const user = db.prepare(
      'SELECT id, email, username, password_hash, name, role, owner_id, phone, store_name, address, pincode, upi_id, gstin, is_open, open_hours FROM users WHERE email = ? OR LOWER(username) = LOWER(?)'
    ).get(loginId.toLowerCase(), loginId);

    if (!user) {
      return res.status(401).json({ error: 'Invalid username/email or password.' });
    }

    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: 'Invalid username/email or password.' });
    }

    const userRole = user.role || 'owner';

    // Cashiers log in via Shopkeeper Portal (role === 'owner')
    if (role === 'customer' && userRole !== 'customer') {
      return res.status(403).json({
        error: 'This account is registered for Shop Management. Please use the Shopkeeper login.'
      });
    }
    if (role === 'owner' && userRole === 'customer') {
      return res.status(403).json({
        error: 'This account is registered as a Customer. Please use the Customer login.'
      });
    }

    const token = signToken(
      { id: user.id, email: user.email, username: user.username, role: userRole },
      process.env.JWT_SECRET,
      '7d'
    );
    setAuthCookie(res, token);

    return res.json({
      token,
      user: {
        id: user.id,
        storeOwnerId: (userRole === 'cashier' && user.owner_id) ? user.owner_id : user.id,
        email: user.email,
        username: user.username,
        name: user.name,
        role: userRole,
        phone: user.phone || '',
        storeName: user.store_name || '',
        address: user.address || '',
        pincode: user.pincode || '',
        upiId: user.upi_id || '',
        gstin: user.gstin || '',
        isOpen: user.is_open !== 0,
        openHours: user.open_hours || '7:00 AM - 10:00 PM'
      }
    });
  } catch (e) {
    console.error('Login error:', e);
    return res.status(500).json({ error: 'Unable to log in. Please try again.' });
  }
});

// POST /api/auth/demo-login - One-click demo account login for owner or customer
router.post('/demo-login', async (req, res) => {
  const { role } = req.body || {};
  const targetRole = role === 'customer' ? 'customer' : 'owner';

  const demoConfig = targetRole === 'customer'
    ? {
        email: 'demo.customer@dailydukaan.local',
        username: 'demo_customer',
        name: 'Demo Customer',
        phone: '9876543210',
        storeName: null,
        address: 'Flat 12, Green Park, Main Road',
        pincode: '411001',
        upiId: '',
        gstin: null
      }
    : {
        email: 'demo.owner@dailydukaan.local',
        username: 'demo_owner',
        name: 'Demo Shopkeeper',
        phone: '9876543200',
        storeName: 'DailyDukaan Demo Store',
        address: 'Shop 1, Market Road, City Center',
        pincode: '411001',
        upiId: 'demo@upi',
        gstin: '27DEMOD1234F1Z5'
      };

  try {
    let user = db.prepare(
      'SELECT id, email, username, name, role, owner_id, phone, store_name, address, pincode, upi_id, gstin, is_open, open_hours FROM users WHERE email = ?'
    ).get(demoConfig.email);

    if (!user) {
      const randomSecret = require('crypto').randomBytes(24).toString('hex');
      const password_hash = await hashPassword(randomSecret);
      const result = db.prepare(
        'INSERT INTO users (email, password_hash, name, username, role, phone, store_name, address, pincode, upi_id, gstin) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        demoConfig.email,
        password_hash,
        demoConfig.name,
        demoConfig.username,
        targetRole,
        demoConfig.phone,
        demoConfig.storeName,
        demoConfig.address,
        demoConfig.pincode,
        demoConfig.upiId || null,
        demoConfig.gstin
      );
      user = db.prepare(
        'SELECT id, email, username, name, role, owner_id, phone, store_name, address, pincode, upi_id, gstin, is_open, open_hours FROM users WHERE id = ?'
      ).get(result.lastInsertRowid);
    }

    const userRole = user.role || targetRole;
    const token = signToken(
      { id: user.id, email: user.email, username: user.username, role: userRole },
      process.env.JWT_SECRET,
      '7d'
    );
    setAuthCookie(res, token);

    return res.json({
      token,
      user: {
        id: user.id,
        storeOwnerId: user.id,
        email: user.email,
        username: user.username,
        name: user.name,
        role: userRole,
        phone: user.phone || '',
        storeName: user.store_name || '',
        address: user.address || '',
        pincode: user.pincode || '',
        upiId: user.upi_id || '',
        gstin: user.gstin || '',
        isOpen: user.is_open !== 0,
        openHours: user.open_hours || '7:00 AM - 10:00 PM'
      }
    });
  } catch (e) {
    console.error('Demo login error:', e);
    return res.status(500).json({ error: 'Unable to start demo session. Please try again.' });
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  res.clearCookie('auth_token', { path: '/' });
  return res.json({ ok: true });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  return res.json({ user: req.user });
});

// PUT /api/auth/profile
router.put('/profile', requireAuth, (req, res) => {
  const { name, email, phone, storeName, address, pincode, upiId, gstin, isOpen, openHours } = req.body || {};
  try {
    const cleanName = typeof name === 'string' ? name.trim().slice(0, 100) : req.user.name;
    const cleanPhone = typeof phone === 'string' ? phone.trim().slice(0, 20) : req.user.phone;
    const cleanStore = typeof storeName === 'string' ? storeName.trim().slice(0, 120) : req.user.storeName;
    const cleanAddress = typeof address === 'string' ? address.trim().slice(0, 300) : req.user.address;
    const cleanPincode = typeof pincode === 'string' ? pincode.trim().slice(0, 12) : req.user.pincode;
    const cleanUpi = typeof upiId === 'string' ? upiId.trim().slice(0, 100) : req.user.upiId;
    const cleanGstin = typeof gstin === 'string' ? gstin.trim().toUpperCase().slice(0, 20) : req.user.gstin;
    const nextIsOpen = typeof isOpen === 'boolean' ? (isOpen ? 1 : 0) : (req.user.isOpen ? 1 : 0);
    const cleanOpenHours = typeof openHours === 'string' && openHours.trim() ? openHours.trim().slice(0, 60) : req.user.openHours;
    let cleanEmail = req.user.email;

    if (typeof email === 'string' && email.trim()) {
      const candidate = email.toLowerCase().trim();
      if (!EMAIL_RE.test(candidate)) {
        return res.status(400).json({ error: 'Invalid email address' });
      }
      if (candidate !== req.user.email) {
        const dup = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(candidate, req.user.id);
        if (dup) return res.status(409).json({ error: 'Email already in use' });
        cleanEmail = candidate;
      }
    }

    db.prepare(`
      UPDATE users
      SET name = ?, email = ?, phone = ?, store_name = ?, address = ?, pincode = ?, upi_id = ?, gstin = ?, is_open = ?, open_hours = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(cleanName || null, cleanEmail, cleanPhone || null, cleanStore || null, cleanAddress || null, cleanPincode || null, cleanUpi || null, cleanGstin || null, nextIsOpen, cleanOpenHours, req.user.id);

    return res.json({
      user: {
        ...req.user,
        name: cleanName || '',
        email: cleanEmail,
        phone: cleanPhone || '',
        storeName: cleanStore || '',
        address: cleanAddress || '',
        pincode: cleanPincode || '',
        upiId: cleanUpi || '',
        gstin: cleanGstin || '',
        isOpen: nextIsOpen === 1,
        openHours: cleanOpenHours
      }
    });
  } catch (e) {
    console.error('Profile update error:', e);
    return res.status(500).json({ error: 'Unable to update profile.' });
  }
});

// POST /api/auth/forgot
router.post('/forgot', async (req, res) => {
  const { identifier } = req.body || {};
  const loginId = (identifier || '').toString().trim();
  if (!loginId) return res.json({ ok: true });

  try {
    const user = db.prepare(
      'SELECT id, email, username FROM users WHERE email = ? OR LOWER(username) = LOWER(?)'
    ).get(loginId.toLowerCase(), loginId);
    if (!user) return res.json({ ok: true });

    const crypto = require('crypto');
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = await bcrypt.hash(otp, 10);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    db.prepare('UPDATE password_resets SET status = "expired" WHERE user_id = ? AND status = "pending"').run(user.id);
    db.prepare(
      'INSERT INTO password_resets (user_id, email, otp_hash, expires_at, attempts, status) VALUES (?, ?, ?, ?, 0, "pending")'
    ).run(user.id, user.email.toLowerCase(), otpHash, expiresAt);

    const to = user.email;
    const subject = 'Your DailyDukaan password reset OTP';
    const html = `<p>Your OTP is <strong>${otp}</strong>. It expires in 10 minutes.</p>`;
    const text = `Your OTP is ${otp}. It expires in 10 minutes.`;
    try {
      await sendMail({ to, subject, html, text });
    } catch (e) {
      console.error('Failed to send OTP email:', e && e.message ? e.message : 'SMTP error');
    }

    return res.json({ ok: true });
  } catch (e) {
    console.error('forgot error:', e);
    return res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/auth/verify-otp
router.post('/verify-otp', async (req, res) => {
  const { identifier, otp } = req.body || {};
  const loginId = (identifier || '').toString().trim();
  if (!loginId || !otp) return res.status(400).json({ error: 'Invalid request' });

  try {
    const user = db.prepare(
      'SELECT id, email FROM users WHERE email = ? OR LOWER(username) = LOWER(?)'
    ).get(loginId.toLowerCase(), loginId);
    if (!user) return res.status(400).json({ error: 'Invalid OTP' });

    const rec = db.prepare('SELECT * FROM password_resets WHERE user_id = ? AND status = "pending" ORDER BY id DESC').get(user.id);
    if (!rec) return res.status(400).json({ error: 'Invalid OTP' });

    const now = new Date();
    const exp = new Date(rec.expires_at);
    if (rec.attempts >= 5) {
      db.prepare('UPDATE password_resets SET status = "locked" WHERE id = ?').run(rec.id);
      return res.status(429).json({ error: 'Too many attempts. Request a new OTP.' });
    }
    if (now > exp) {
      db.prepare('UPDATE password_resets SET status = "expired" WHERE id = ?').run(rec.id);
      return res.status(400).json({ error: 'OTP expired. Request a new one.' });
    }

    const ok = await bcrypt.compare(String(otp), rec.otp_hash);
    if (!ok) {
      db.prepare('UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?').run(rec.id);
      return res.status(400).json({ error: 'Invalid OTP' });
    }

    db.prepare('UPDATE password_resets SET status = "verified" WHERE id = ?').run(rec.id);
    const token = signToken({ type: 'pwd_reset', pr_id: rec.id, uid: user.id }, process.env.JWT_SECRET, '10m');
    return res.json({ token });
  } catch (e) {
    console.error('verify-otp error:', e);
    return res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/auth/reset-password
router.post('/reset-password', async (req, res) => {
  const { newPassword, token } = req.body || {};
  if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 128) {
    return res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
  }
  try {
    const payload = (() => {
      try {
        return require('jsonwebtoken').verify(token, process.env.JWT_SECRET);
      } catch (_) {
        return null;
      }
    })();
    if (!payload || payload.type !== 'pwd_reset') return res.status(400).json({ error: 'Invalid token' });

    const rec = db.prepare('SELECT * FROM password_resets WHERE id = ?').get(payload.pr_id);
    if (!rec || rec.status !== 'verified') return res.status(400).json({ error: 'Invalid token' });

    const user = db.prepare('SELECT id, email FROM users WHERE id = ?').get(rec.user_id);
    if (!user) return res.status(400).json({ error: 'Invalid token' });

    const hash = await hashPassword(newPassword);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
    db.prepare('UPDATE password_resets SET status = "used" WHERE id = ?').run(rec.id);
    return res.json({ ok: true });
  } catch (e) {
    console.error('reset-password error:', e);
    return res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
