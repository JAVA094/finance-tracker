'use strict';
const { query } = require('../db/pool');

const COLS = `id, title, target_amount AS "targetAmount", saved_amount AS "savedAmount",
              deadline, created_at AS "createdAt"`;

async function list(userId) {
  const { rows } = await query(`SELECT ${COLS} FROM goals WHERE user_id = $1 ORDER BY created_at DESC, id DESC`, [
    userId,
  ]);
  return rows;
}

async function create(userId, { title, targetAmount, deadline }) {
  const { rows } = await query(
    `INSERT INTO goals (user_id, title, target_amount, deadline) VALUES ($1, $2, $3, $4) RETURNING ${COLS}`,
    [userId, title, targetAmount, deadline],
  );
  return rows[0];
}

async function update(userId, id, { title, targetAmount, deadline }) {
  const { rows } = await query(
    `UPDATE goals SET title = $3, target_amount = $4, deadline = $5 WHERE id = $1 AND user_id = $2 RETURNING ${COLS}`,
    [id, userId, title, targetAmount, deadline],
  );
  return rows[0] || null;
}

async function findForUpdate(client, userId, id) {
  const { rows } = await client.query(`SELECT ${COLS} FROM goals WHERE id = $1 AND user_id = $2 FOR UPDATE`, [
    id,
    userId,
  ]);
  return rows[0] || null;
}

async function addToSaved(client, userId, id, delta) {
  const { rows } = await client.query(
    `UPDATE goals SET saved_amount = saved_amount + $3 WHERE id = $1 AND user_id = $2 RETURNING ${COLS}`,
    [id, userId, delta],
  );
  return rows[0];
}

async function remove(userId, id) {
  const { rowCount } = await query('DELETE FROM goals WHERE id = $1 AND user_id = $2', [id, userId]);
  return rowCount > 0;
}

module.exports = { list, create, update, findForUpdate, addToSaved, remove };

// ---- contributions -----------------------------------------------------------

async function findById(userId, id) {
  const { rows } = await query(
    `SELECT ${COLS}, (SELECT COUNT(*) FROM goal_contributions c WHERE c.goal_id = goals.id) AS "contributionsCount"
     FROM goals WHERE id = $1 AND user_id = $2`,
    [id, userId],
  );
  return rows[0] || null;
}

async function listContributions(userId, goalId) {
  const { rows } = await query(
    `SELECT c.id, c.type, c.amount, c.note, c.occurred_on AS "occurredOn", c.created_at AS "createdAt",
            (t.id IS NOT NULL) AS "inBalance"
     FROM goal_contributions c
     LEFT JOIN transactions t ON t.goal_contribution_id = c.id AND t.user_id = c.user_id
     WHERE c.goal_id = $1 AND c.user_id = $2
     ORDER BY c.occurred_on DESC, c.id DESC`,
    [goalId, userId],
  );
  return rows;
}

/** NUMERIC comparison in SQL (no floats): would withdrawing `amount` go below zero? */
async function wouldGoNegative(client, goalId, amount) {
  const { rows } = await client.query('SELECT saved_amount < $2::numeric AS neg FROM goals WHERE id = $1', [goalId, amount]);
  return rows[0].neg;
}

async function insertContribution(client, userId, goalId, c) {
  const { rows } = await client.query(
    `INSERT INTO goal_contributions (goal_id, user_id, type, amount, note, occurred_on)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [goalId, userId, c.type, c.amount, c.note, c.occurredOn],
  );
  return rows[0].id;
}

async function findContribution(client, userId, goalId, contributionId) {
  const { rows } = await client.query(
    'SELECT id, type, amount FROM goal_contributions WHERE id = $1 AND goal_id = $2 AND user_id = $3',
    [contributionId, goalId, userId],
  );
  return rows[0] || null;
}

async function deleteContribution(client, userId, contributionId) {
  // ON DELETE CASCADE also removes the linked balance transaction
  await client.query('DELETE FROM goal_contributions WHERE id = $1 AND user_id = $2', [contributionId, userId]);
}

/** saved_amount is always re-derived from the contributions (Σ deposits − Σ withdrawals). */
async function recalcSaved(client, goalId) {
  const { rows } = await client.query(
    `UPDATE goals g SET saved_amount = s.total
     FROM (SELECT COALESCE(SUM(CASE WHEN type = 'deposit' THEN amount ELSE -amount END), 0) AS total
           FROM goal_contributions WHERE goal_id = $1) s
     WHERE g.id = $1
     RETURNING ${COLS.replace(/\s+/g, ' ')}`,
    [goalId],
  );
  return rows[0];
}

async function insertSavingsTx(client, userId, t) {
  await client.query(
    `INSERT INTO transactions (user_id, category_id, amount, type, method, note, occurred_on, goal_contribution_id)
     VALUES ($1, $2, $3, $4, 'transfer', $5, $6, $7)`,
    [userId, t.categoryId, t.amount, t.type, t.note, t.occurredOn, t.contributionId],
  );
}

module.exports.findById = findById;
module.exports.listContributions = listContributions;
module.exports.wouldGoNegative = wouldGoNegative;
module.exports.insertContribution = insertContribution;
module.exports.findContribution = findContribution;
module.exports.deleteContribution = deleteContribution;
module.exports.recalcSaved = recalcSaved;
module.exports.insertSavingsTx = insertSavingsTx;
