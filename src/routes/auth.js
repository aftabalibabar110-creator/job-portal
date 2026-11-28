const express = require('express');
const bcrypt = require('bcryptjs');
const { getPool, withTransaction } = require('../db');
const { HttpError, wrap } = require('../middleware/errors');
const { signToken, requireAuth } = require('../middleware/auth');
const { validateRegistration } = require('../lib/validate');

const router = express.Router();

// A real bcrypt hash used to keep login timing the same when the e-mail doesn't exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

// POST /api/auth/register   (role: "candidate" or "employer")
router.post(
  '/register',
  wrap(async (req, res) => {
    const { value, error } = validateRegistration(req.body);
    if (error) throw new HttpError(400, error);

    const hash = await bcrypt.hash(value.password, 10);

    const user = await withTransaction(async (conn) => {
      let result;
      try {
        [result] = await conn.execute(
          'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
          [value.name, value.email, hash, value.role]
        );
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'That email is already registered.');
        throw err;
      }
      if (value.role === 'employer') {
        await conn.execute(
          'INSERT INTO employers (user_id, company_name, website, location, description) VALUES (?, ?, ?, ?, ?)',
          [result.insertId, value.company_name, value.website, value.location, value.description]
        );
      } else {
        await conn.execute('INSERT INTO candidates (user_id) VALUES (?)', [result.insertId]);
      }
      return { id: result.insertId, name: value.name, email: value.email, role: value.role };
    });

    res.status(201).json({ user, token: signToken(user) });
  })
);

// POST /api/auth/login
router.post(
  '/login',
  wrap(async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password) throw new HttpError(400, 'Email and password are required.');

    const [rows] = await getPool().execute(
      'SELECT id, name, email, role, password_hash, is_active FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    const row = rows[0];
    const ok = await bcrypt.compare(password, row ? row.password_hash : DUMMY_HASH);
    if (!row || !ok) throw new HttpError(401, 'Incorrect email or password.');
    if (!row.is_active) throw new HttpError(403, 'This account has been deactivated.');

    const user = { id: row.id, name: row.name, email: row.email, role: row.role };
    res.json({ user, token: signToken(user) });
  })
);

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));

module.exports = router;
