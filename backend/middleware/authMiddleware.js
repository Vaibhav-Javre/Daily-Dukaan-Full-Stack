const { verifyToken } = require('../auth');
const db = require('../db');

function extractToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    const t = header.slice(7).trim();
    if (t) return t;
  }
  if (req.cookies && req.cookies.auth_token) {
    return String(req.cookies.auth_token).trim();
  }
  // Support SSE EventSource token via query param only for GET /api/events
  if (req.method === 'GET' && (req.baseUrl + req.path) === '/api/events' && req.query && req.query.token) {
    return String(req.query.token).trim();
  }
  return null;
}

function loadUserFromToken(token) {
  if (!token) return null;
  try {
    const payload = verifyToken(token, process.env.JWT_SECRET);
    if (!payload || !payload.id || payload.type === 'pwd_reset') return null;
    const user = db.prepare(
      'SELECT id, email, username, name, role, owner_id, phone, store_name, address, pincode, upi_id, gstin, is_open, open_hours FROM users WHERE id = ?'
    ).get(payload.id);
    if (!user) return null;
    const role = user.role || 'owner';
    const storeOwnerId = (role === 'cashier' && user.owner_id) ? user.owner_id : user.id;

    // If cashier, inherit store metadata from owner
    let ownerMeta = null;
    if (role === 'cashier' && user.owner_id) {
      ownerMeta = db.prepare('SELECT store_name, address, pincode, upi_id, gstin, is_open, open_hours FROM users WHERE id = ?').get(user.owner_id);
    }

    return {
      id: user.id,
      storeOwnerId,
      email: user.email,
      username: user.username,
      name: user.name,
      role,
      ownerId: user.owner_id || null,
      phone: user.phone || '',
      storeName: (ownerMeta?.store_name ?? user.store_name) || '',
      address: (ownerMeta?.address ?? user.address) || '',
      pincode: (ownerMeta?.pincode ?? user.pincode) || '',
      upiId: (ownerMeta?.upi_id ?? user.upi_id) || '',
      gstin: (ownerMeta?.gstin ?? user.gstin) || '',
      isOpen: (ownerMeta ? ownerMeta.is_open : user.is_open) !== 0,
      openHours: (ownerMeta?.open_hours ?? user.open_hours) || '7:00 AM - 10:00 PM'
    };
  } catch (_) {
    return null;
  }
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) return res.status(401).json({ error: 'Authentication required' });

  const user = loadUserFromToken(token);
  if (!user) return res.status(401).json({ error: 'Invalid or expired session' });

  req.user = user;
  next();
}

function optionalAuth(req, res, next) {
  const token = extractToken(req);
  if (token) {
    const user = loadUserFromToken(token);
    if (user) req.user = user;
  }
  next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient permissions' });
    }
    next();
  };
}

module.exports = { requireAuth, optionalAuth, requireRole, extractToken };
