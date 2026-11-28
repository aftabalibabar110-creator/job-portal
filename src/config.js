// All settings come from environment variables, with sensible local defaults.
const path = require('path');

const config = {
  port: Number(process.env.PORT) || 4000,
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    name: process.env.DB_NAME || 'job_portal',
  },
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  adminEmail: process.env.ADMIN_EMAIL || '',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  maxResumeBytes: (Number(process.env.MAX_RESUME_MB) || 5) * 1024 * 1024,
  uploadDir: path.join(__dirname, '..', 'uploads'),
};

if (!/^[A-Za-z0-9_]+$/.test(config.db.name)) {
  console.error('DB_NAME may only contain letters, numbers and underscores.');
  process.exit(1);
}
if (config.jwtSecret === 'dev-only-secret-change-me') {
  console.warn('WARNING: using the default JWT_SECRET. Set JWT_SECRET before deploying.');
}

module.exports = config;
