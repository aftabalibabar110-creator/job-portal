const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('./config');

let pool;

/** Creates the database + tables (from schema.sql) if needed, then opens the pool. */
async function initDb() {
  const conn = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    multipleStatements: true,
  });
  await conn.query(
    `CREATE DATABASE IF NOT EXISTS \`${config.db.name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  await conn.query(`USE \`${config.db.name}\``);

  // Run every CREATE TABLE from schema.sql (skip its CREATE DATABASE / USE lines).
  const sql = fs
    .readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8')
    .replace(/^\s*--.*$/gm, '')
    .replace(/CREATE DATABASE[^;]*;/i, '')
    .replace(/USE\s+\w+\s*;/i, '');
  await conn.query(sql);
  await conn.end();

  pool = mysql.createPool({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.name,
    waitForConnections: true,
    connectionLimit: 10,
  });
  return pool;
}

const getPool = () => {
  if (!pool) throw new Error('Database not initialised');
  return pool;
};

/** Run several queries atomically. fn receives a connection; throw to roll back. */
async function withTransaction(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { initDb, getPool, withTransaction };
