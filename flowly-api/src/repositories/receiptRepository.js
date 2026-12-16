'use strict';
const { query } = require('../db/pool');

async function upsert(userId, transactionId, { mimeType, data }) {
  await query(
    `INSERT INTO receipts (transaction_id, user_id, mime_type, size_bytes, data) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (transaction_id) DO UPDATE
       SET mime_type = EXCLUDED.mime_type, size_bytes = EXCLUDED.size_bytes, data = EXCLUDED.data, created_at = now()`,
    [transactionId, userId, mimeType, data.length, data],
  );
}

async function find(userId, transactionId) {
  const { rows } = await query(
    `SELECT mime_type AS "mimeType", data FROM receipts WHERE transaction_id = $1 AND user_id = $2`,
    [transactionId, userId],
  );
  return rows[0] || null;
}

async function remove(userId, transactionId) {
  const { rowCount } = await query('DELETE FROM receipts WHERE transaction_id = $1 AND user_id = $2', [
    transactionId,
    userId,
  ]);
  return rowCount > 0;
}

module.exports = { upsert, find, remove };
