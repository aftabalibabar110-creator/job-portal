const express = require('express');
const { getPool } = require('../db');
const { HttpError, wrap } = require('../middleware/errors');
const { requireAuth, requireRole } = require('../middleware/auth');
const { paginate, pageInfo } = require('../lib/paginate');

const router = express.Router();
router.use(requireAuth, requireRole('admin'));

// GET /api/admin/stats   Platform-wide reporting
router.get(
  '/stats',
  wrap(async (req, res) => {
    const pool = getPool();
    const toMap = (rows, key) => Object.fromEntries(rows.map((r) => [r[key], Number(r.n)]));

    const [users] = await pool.query('SELECT role, COUNT(*) AS n FROM users GROUP BY role');
    const [jobs] = await pool.query('SELECT status, COUNT(*) AS n FROM jobs GROUP BY status');
    const [apps] = await pool.query('SELECT status, COUNT(*) AS n FROM applications GROUP BY status');
    const [perDay] = await pool.query(
      `SELECT DATE(applied_at) AS day, COUNT(*) AS applications
       FROM applications WHERE applied_at >= (NOW() - INTERVAL 30 DAY)
       GROUP BY DATE(applied_at) ORDER BY day`
    );
    const [topJobs] = await pool.query(
      `SELECT j.id, j.title, e.company_name, COUNT(a.id) AS applications
       FROM jobs j JOIN employers e ON e.id = j.employer_id LEFT JOIN applications a ON a.job_id = j.id
       GROUP BY j.id, j.title, e.company_name ORDER BY applications DESC, j.id DESC LIMIT 5`
    );

    const totalApps = Object.values(toMap(apps, 'status')).reduce((a, b) => a + b, 0);
    res.json({
      users: toMap(users, 'role'),
      jobs: toMap(jobs, 'status'),
      applications: { total: totalApps, by_status: toMap(apps, 'status') },
      applications_last_30_days: perDay,
      top_jobs_by_applications: topJobs,
    });
  })
);

// GET /api/admin/users?role=&q=&active=true|false&page=
router.get(
  '/users',
  wrap(async (req, res) => {
    const where = ['1=1'];
    const params = [];
    if (req.query.role) {
      if (!['admin', 'employer', 'candidate'].includes(req.query.role)) throw new HttpError(400, 'Invalid role.');
      where.push('role = ?');
      params.push(req.query.role);
    }
    if (req.query.active === 'true' || req.query.active === 'false') {
      where.push('is_active = ?');
      params.push(req.query.active === 'true' ? 1 : 0);
    }
    if (req.query.q) {
      const like = `%${String(req.query.q).replace(/[\\%_]/g, (c) => '\\' + c)}%`;
      where.push('(name LIKE ? OR email LIKE ?)');
      params.push(like, like);
    }
    const { limit, page, offset } = paginate(req.query, 20);
    const pool = getPool();
    const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM users WHERE ${where.join(' AND ')}`, params);
    const [users] = await pool.execute(
      `SELECT id, name, email, role, is_active, created_at FROM users WHERE ${where.join(' AND ')}
       ORDER BY created_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`,
      params
    );
    res.json({ users, pagination: pageInfo(page, limit, total) });
  })
);

// PATCH /api/admin/users/:id   body: { is_active: true|false }   (deactivate / reactivate an account)
router.patch(
  '/users/:id',
  wrap(async (req, res) => {
    if (typeof req.body?.is_active !== 'boolean') throw new HttpError(400, 'is_active (true or false) is required.');
    if (Number(req.params.id) === req.user.id) throw new HttpError(400, 'You cannot change your own account status.');
    const [r] = await getPool().execute('UPDATE users SET is_active = ? WHERE id = ?', [req.body.is_active ? 1 : 0, req.params.id]);
    if (r.affectedRows === 0) {
      const [rows] = await getPool().execute('SELECT id FROM users WHERE id = ?', [req.params.id]);
      if (!rows[0]) throw new HttpError(404, 'User not found.');
    }
    res.json({ message: req.body.is_active ? 'User activated.' : 'User deactivated.' });
  })
);

// DELETE /api/admin/users/:id   Permanently deletes the user and everything they own.
router.delete(
  '/users/:id',
  wrap(async (req, res) => {
    if (Number(req.params.id) === req.user.id) throw new HttpError(400, 'You cannot delete your own account.');
    const [r] = await getPool().execute('DELETE FROM users WHERE id = ?', [req.params.id]);
    if (r.affectedRows === 0) throw new HttpError(404, 'User not found.');
    res.json({ message: 'User deleted.' });
  })
);

module.exports = router;
