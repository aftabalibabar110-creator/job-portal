/*
  Job Portal API - Express + MySQL
 */
const bcrypt = require('bcryptjs');
const config = require('./src/config');
const { initDb, getPool } = require('./src/db');
const app = require('./src/app');

/* Creates the first admin account from ADMIN_EMAIL / ADMIN_PASSWORD if no admin exists yet. */
async function seedAdmin() {
  if (!config.adminEmail || !config.adminPassword) return;
  const [rows] = await getPool().execute("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
  if (rows.length) return;
  const hash = await bcrypt.hash(config.adminPassword, 10);
  await getPool().execute(
    "INSERT INTO users (name, email, password_hash, role) VALUES ('Administrator', ?, ?, 'admin')",
    [config.adminEmail.toLowerCase(), hash]
  );
  console.log(`Admin account created: ${config.adminEmail}`);
}

initDb()
  .then(seedAdmin)
  .then(() => {
    app.listen(config.port, () => console.log(`Job portal API running at http://localhost:${config.port}`));
  })
  .catch((err) => {
    if (err.code === 'ECONNREFUSED') {
      console.error(`Cannot connect to MySQL at ${config.db.host}:${config.db.port}. Is the MySQL server running?`);
    } else if (err.code === 'ER_ACCESS_DENIED_ERROR') {
      console.error('MySQL rejected the username/password. Check DB_USER and DB_PASSWORD.');
    } else {
      console.error('Failed to start:', err);
    }
    process.exit(1);
  });
