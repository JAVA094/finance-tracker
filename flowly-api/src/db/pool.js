'use strict';
const { Pool, types } = require('pg');
const env = require('../config/env');

// DATE (OID 1082) -> keep as 'YYYY-MM-DD' string to avoid timezone shifts.
types.setTypeParser(1082, (v) => v);
// BIGINT/BIGSERIAL (OID 20) -> number (ids and counts stay far below 2^53).
types.setTypeParser(20, (v) => Number(v));
// NUMERIC (OID 1700) -> number for JSON. Money is stored and summed exactly as
// NUMERIC(12,2) in PostgreSQL; values of this size are represented exactly
// enough for display (12 significant digits < 15-17 safe digits of a double).
types.setTypeParser(1700, (v) => Number(v));

const pool = new Pool({
  connectionString: env.DATABASE_URL,
  // Render requires SSL; its managed certificate chain is not in Node's CA store,
  // so rejectUnauthorized:false is used only when DATABASE_SSL=true (documented decision).
  ssl: env.DATABASE_SSL ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on('error', (err) => {
  console.error('[db] idle client error', err.message);
});

/** Runs fn(client) inside BEGIN … COMMIT, rolling back on any error. */
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, withTransaction, query: (text, params) => pool.query(text, params) };
