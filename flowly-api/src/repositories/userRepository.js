'use strict';
const { query } = require('../db/pool');

const PUBLIC = `id, email, display_name AS "displayName", currency, created_at AS "createdAt"`;

async function findByEmail(email) {
  const { rows } = await query(`SELECT ${PUBLIC}, password_hash AS "passwordHash" FROM users WHERE email = $1`, [email]);
  return rows[0] || null;
}

async function findById(id, db = { query }) {
  const { rows } = await db.query(`SELECT ${PUBLIC} FROM users WHERE id = $1`, [id]);
  return rows[0] || null;
}

async function findWithHashById(id) {
  const { rows } = await query(`SELECT ${PUBLIC}, password_hash AS "passwordHash" FROM users WHERE id = $1`, [id]);
  return rows[0] || null;
}

async function create(client, { email, displayName, passwordHash }) {
  const { rows } = await client.query(
    `INSERT INTO users (email, display_name, password_hash) VALUES ($1, $2, $3) RETURNING ${PUBLIC}`,
    [email, displayName, passwordHash],
  );
  return rows[0];
}

async function updateProfile(id, { displayName, currency }) {
  const { rows } = await query(
    `UPDATE users SET display_name = COALESCE($2, display_name), currency = COALESCE($3, currency)
     WHERE id = $1 RETURNING ${PUBLIC}`,
    [id, displayName ?? null, currency ?? null],
  );
  return rows[0] || null;
}

async function updatePassword(client, id, passwordHash) {
  await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, passwordHash]);
}

async function remove(id) {
  const { rowCount } = await query('DELETE FROM users WHERE id = $1', [id]);
  return rowCount > 0;
}

module.exports = { findByEmail, findById, findWithHashById, create, updateProfile, updatePassword, remove };
