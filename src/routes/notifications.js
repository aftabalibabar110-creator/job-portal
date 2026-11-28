const express = require('express');
const { getPool } = require('../db');
const { HttpError, wrap } = require('../middleware/errors');
const { requireAuth } = require('../middleware/auth');
const { paginate, pageInfo } = require('../lib/paginate');

const router = express.Router();
router.use(requireAuth);

// GET /api/notifications?unread=true&page=1
router.get(
  '/',
  wrap(async (req, res) => {
    const where = ['user_id = ?'];
    const params = [req.user.id];
    if (req.query.unread === 'true') where.push('is_read = 0');
    const { limit, page, offset } = paginate(req.query, 20);
    const pool = getPool();

    const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM notifications WHERE ${where.join(' AND ')}`, params);
    const [[{ unread }]] = await pool.execute('SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND is_read = 0', [req.user.id]);
    const [notifications] = await pool.execute(
      `SELECT id, type, message, link, is_read, created_at FROM notifications
       WHERE ${where.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`,
      params
    );
    res.json({ notifications, unread_count: unread, pagination: pageInfo(page, limit, total) });
  })
);

// POST /api/notifications/read-all   (declared before /:id so "read-all" isn't treated as an id)
router.post(
  '/read-all',
  wrap(async (req, res) => {
    const [r] = await getPool().execute('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', [req.user.id]);
    res.json({ marked_read: r.affectedRows });
  })
);

// PATCH /api/notifications/:id/read
router.patch(
  '/:id/read',
  wrap(async (req, res) => {
    const [r] = await getPool().execute('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
    if (r.affectedRows === 0) {
      // affectedRows is 0 both for "not found" and "already read": distinguish them
      const [rows] = await getPool().execute('SELECT id FROM notifications WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
      if (!rows[0]) throw new HttpError(404, 'Notification not found.');
    }
    res.json({ message: 'Marked as read.' });
  })
);

module.exports = router;
