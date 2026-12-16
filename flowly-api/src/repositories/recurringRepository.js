'use strict';
const { query } = require('../db/pool');

const COLS = `r.id, r.type, r.amount, r.method, r.note, r.frequency,
              r.start_date AS "startDate", r.next_run AS "nextRun", r.runs_count AS "runsCount", r.active,
              r.category_id AS "categoryId", c.name AS "categoryName", c.emoji AS "categoryEmoji",
              c.color AS "categoryColor"`;

async function list(userId) {
  const { rows } = await query(
    `SELECT ${COLS} FROM recurring_rules r JOIN categories c ON c.id = r.category_id
     WHERE r.user_id = $1 ORDER BY r.active DESC, r.next_run`,
    [userId],
  );
  return rows;
}

async function findById(userId, id) {
  const { rows } = await query(
    `SELECT ${COLS} FROM recurring_rules r JOIN categories c ON c.id = r.category_id
     WHERE r.id = $1 AND r.user_id = $2`,
    [id, userId],
  );
  return rows[0] || null;
}

async function create(userId, r) {
  const { rows } = await query(
    `INSERT INTO recurring_rules (user_id, category_id, type, amount, method, note, frequency, start_date, next_run)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8) RETURNING id`,
    [userId, r.categoryId, r.type, r.amount, r.method, r.note, r.frequency, r.startDate],
  );
  return rows[0].id;
}

async function setActive(userId, id, active) {
  const { rowCount } = await query('UPDATE recurring_rules SET active = $3 WHERE id = $1 AND user_id = $2', [
    id,
    userId,
    active,
  ]);
  return rowCount > 0;
}

async function remove(userId, id) {
  const { rowCount } = await query('DELETE FROM recurring_rules WHERE id = $1 AND user_id = $2', [id, userId]);
  return rowCount > 0;
}

async function hasDue(userId, today) {
  const { rows } = await query(
    'SELECT 1 FROM recurring_rules WHERE user_id = $1 AND active AND next_run <= $2 LIMIT 1',
    [userId, today],
  );
  return rows.length > 0;
}

/** Locks due rules so concurrent requests cannot generate duplicates. */
async function lockDue(client, userId, today) {
  const { rows } = await client.query(
    `SELECT id, category_id AS "categoryId", type, amount, method, note, frequency,
            start_date AS "startDate", runs_count AS "runsCount", next_run AS "nextRun"
     FROM recurring_rules WHERE user_id = $1 AND active AND next_run <= $2 FOR UPDATE`,
    [userId, today],
  );
  return rows;
}

async function advance(client, id, runsCount, nextRun) {
  await client.query('UPDATE recurring_rules SET runs_count = $2, next_run = $3 WHERE id = $1', [
    id,
    runsCount,
    nextRun,
  ]);
}

module.exports = { list, findById, create, setActive, remove, hasDue, lockDue, advance };
