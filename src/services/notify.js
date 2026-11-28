const { getPool } = require('../db');

/**
 * Creates an in-app notification. Pass a transaction connection as `conn` to make it part of that transaction.
 *
 * To also send e-mail, add nodemailer here and send a message after the INSERT -
 * every notification in the app goes through this one function.
 */
async function notify(userId, type, message, link = null, conn = null) {
  const db = conn || getPool();
  await db.execute(
    'INSERT INTO notifications (user_id, type, message, link) VALUES (?, ?, ?, ?)',
    [userId, type, String(message).slice(0, 500), link]
  );
}

module.exports = { notify };
