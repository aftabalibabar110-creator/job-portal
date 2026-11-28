const jwt = require('jsonwebtoken');
const config = require('../config');
const { getPool } = require('../db');
const { HttpError, wrap } = require('./errors');

const signToken = (user) =>
  jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });

/** Requires "Authorization: Bearer <token>". Sets req.user = { id, name, email, role }. */
const requireAuth = wrap(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw new HttpError(401, 'Login required.');

  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    throw new HttpError(401, 'Invalid or expired token.');
  }

  // Look the user up each time so deactivated accounts lose access immediately.
  const [rows] = await getPool().execute(
    'SELECT id, name, email, role, is_active FROM users WHERE id = ? LIMIT 1',
    [payload.sub]
  );
  const user = rows[0];
  if (!user || !user.is_active) throw new HttpError(401, 'Account not found or deactivated.');

  req.user = { id: user.id, name: user.name, email: user.email, role: user.role };
  next();
});

/** Usage: requireRole('employer')  or  requireRole('admin', 'employer') */
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return next(new HttpError(403, 'You do not have permission to do that.'));
  }
  next();
};

/** Returns the employer / candidate profile row for the logged-in user. */
async function getEmployer(userId) {
  const [rows] = await getPool().execute('SELECT * FROM employers WHERE user_id = ? LIMIT 1', [userId]);
  if (!rows[0]) throw new HttpError(403, 'Employer profile not found.');
  return rows[0];
}

async function getCandidate(userId) {
  const [rows] = await getPool().execute('SELECT * FROM candidates WHERE user_id = ? LIMIT 1', [userId]);
  if (!rows[0]) throw new HttpError(403, 'Candidate profile not found.');
  return rows[0];
}

module.exports = { signToken, requireAuth, requireRole, getEmployer, getCandidate };
