'use strict';
const { query } = require('../db/pool');

async function insert(db, { userId, tokenHash, expiresAt }) {
  await db.query('INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)', [
    userId,
    tokenHash,
    expiresAt,
  ]);
}

async function findByHashForUpdate(client, tokenHash) {
  const { rows } = await client.query(
    `SELECT id, user_id AS "userId", expires_at AS "expiresAt", revoked_at AS "revokedAt"
     FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`,
    [tokenHash],
  );
  return rows[0] || null;
}

async function revoke(db, id) {
  await db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [id]);
}

async function revokeByHash(tokenHash) {
  await query('UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [
    tokenHash,
  ]);
}

async function revokeAllForUser(db, userId) {
  await db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [
    userId,
  ]);
}

/** Housekeeping: expired tokens are useless (even for reuse detection). */
async function deleteExpiredForUser(userId) {
  await query('DELETE FROM refresh_tokens WHERE user_id = $1 AND expires_at < now()', [userId]);
}

module.exports = { insert, findByHashForUpdate, revoke, revokeByHash, revokeAllForUser, deleteExpiredForUser };
