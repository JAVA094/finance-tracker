'use strict';
const { query } = require('../db/pool');

const COLS = `id, name, emoji, color, type, is_system AS "isSystem"`;

const SYSTEM_DEBT_NAME = 'Debt / Loan'; // constant, not user input

const DEFAULTS = [
  ['Food', '🍔', '#FF8A5C', 'expense'],
  ['Transport', '🚌', '#5CC8FF', 'expense'],
  ['Shopping', '🛍️', '#FF5CAD', 'expense'],
  ['Fun', '🎮', '#7C5CFF', 'expense'],
  ['Bills', '🧾', '#FFB020', 'expense'],
  ['Coffee', '☕', '#C68B59', 'expense'],
  ['Health', '💊', '#3DD6C8', 'expense'],
  ['Education', '📚', '#6C8CFF', 'expense'],
  ['Other', '💸', '#9A9AB0', 'expense'],
  ['Salary', '💼', '#3DFFA2', 'income'],
  ['Scholarship', '🎓', '#C6FF3D', 'income'],
  ['Freelance', '💻', '#5CC8FF', 'income'],
  ['Gifts', '🎁', '#FF5CAD', 'income'],
  ['Other income', '💰', '#9A9AB0', 'income'],
];

/** Seeds the default categories for a new user in one multi-row INSERT. */
async function insertDefaults(client, userId) {
  const values = [];
  const params = [userId];
  DEFAULTS.forEach(([name, emoji, color, type], i) => {
    const b = i * 4;
    values.push(`($1, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5})`);
    params.push(name, emoji, color, type);
  });
  await client.query(
    `INSERT INTO categories (user_id, name, emoji, color, type) VALUES ${values.join(', ')}`,
    params,
  );
  // System categories used only by Debts (one per type; cannot be edited/deleted/picked)
  await client.query(
    `INSERT INTO categories (user_id, name, emoji, color, type, is_system, system_key) VALUES
       ($1, '${SYSTEM_DEBT_NAME}', '🤝', '#9A9AB0', 'income', TRUE, 'debt'), ($1, '${SYSTEM_DEBT_NAME}', '🤝', '#9A9AB0', 'expense', TRUE, 'debt'),
       ($1, 'Savings', '🐷', '#C6FF3D', 'income', TRUE, 'savings'), ($1, 'Savings', '🐷', '#C6FF3D', 'expense', TRUE, 'savings')`,
    [userId],
  );
}

/** The user's system category id ('debt' | 'savings') for a transaction type. */
async function systemCategoryId(db, userId, key, type) {
  const { rows } = await db.query(
    'SELECT id FROM categories WHERE user_id = $1 AND system_key = $2 AND type = $3',
    [userId, key, type],
  );
  return rows[0]?.id;
}
const systemDebtCategoryId = (db, userId, type) => systemCategoryId(db, userId, 'debt', type);

async function listByUser(userId) {
  const { rows } = await query(
    `SELECT ${COLS},
       (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.id) AS "usageCount"
     FROM categories c WHERE user_id = $1 ORDER BY type DESC, name`,
    [userId],
  );
  return rows;
}

async function findById(userId, id) {
  const { rows } = await query(`SELECT ${COLS} FROM categories WHERE id = $1 AND user_id = $2`, [id, userId]);
  return rows[0] || null;
}

async function create(userId, { name, emoji, color, type }) {
  const { rows } = await query(
    `INSERT INTO categories (user_id, name, emoji, color, type) VALUES ($1, $2, $3, $4, $5) RETURNING ${COLS}`,
    [userId, name, emoji, color, type],
  );
  return rows[0];
}

async function update(userId, id, { name, emoji, color }) {
  const { rows } = await query(
    `UPDATE categories SET name = $3, emoji = $4, color = $5 WHERE id = $1 AND user_id = $2 RETURNING ${COLS}`,
    [id, userId, name, emoji, color],
  );
  return rows[0] || null;
}

async function remove(userId, id) {
  const { rowCount } = await query('DELETE FROM categories WHERE id = $1 AND user_id = $2', [id, userId]);
  return rowCount > 0;
}

module.exports = { systemCategoryId, systemDebtCategoryId, SYSTEM_DEBT_NAME, insertDefaults, listByUser, findById, create, update, remove, DEFAULTS };
