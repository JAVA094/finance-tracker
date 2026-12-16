'use strict';
const { query } = require('../db/pool');

const SELECT = `
  SELECT t.id, t.type, t.amount, t.method, t.note,
         t.occurred_on AS "occurredOn", t.category_id AS "categoryId",
         c.name AS "categoryName", c.emoji AS "categoryEmoji", c.color AS "categoryColor",
         (t.recurring_id IS NOT NULL) AS "isRecurring",
         t.debt_id AS "debtId", d.direction AS "debtDirection", d.person_name AS "debtPerson",
         t.goal_contribution_id AS "goalContributionId", gc.goal_id AS "goalId", gc.type AS "goalContributionType", g.title AS "goalTitle",
         EXISTS (SELECT 1 FROM receipts r WHERE r.transaction_id = t.id) AS "hasReceipt",
         t.created_at AS "createdAt", t.updated_at AS "updatedAt"
  FROM transactions t
  JOIN categories c ON c.id = t.category_id
  LEFT JOIN debts d ON d.id = t.debt_id AND d.user_id = t.user_id
  LEFT JOIN goal_contributions gc ON gc.id = t.goal_contribution_id AND gc.user_id = t.user_id
  LEFT JOIN goals g ON g.id = gc.goal_id`;

/** Sort keys come from an allow-list — user input never reaches ORDER BY directly. */
const ORDER_BY = {
  date_desc: 't.occurred_on DESC, t.id DESC',
  date_asc: 't.occurred_on ASC, t.id ASC',
  amount_desc: 't.amount DESC, t.id DESC',
  amount_asc: 't.amount ASC, t.id ASC',
};

/** Escapes LIKE wildcards so "%" and "_" in a search are matched literally. */
const likeEscape = (s) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

function buildWhere(userId, f) {
  const where = ['t.user_id = $1'];
  const params = [userId];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (f.type) add('t.type = ?', f.type);
  if (f.categoryId) add('t.category_id = ?', f.categoryId);
  if (f.method) add('t.method = ?', f.method);
  if (f.from) add('t.occurred_on >= ?', f.from);
  if (f.to) add('t.occurred_on <= ?', f.to);
  if (f.q) {
    params.push(`%${likeEscape(f.q)}%`);
    const p = `$${params.length}`;
    where.push(`(t.note ILIKE ${p} OR c.name ILIKE ${p})`);
  }
  return { where: where.join(' AND '), params };
}

async function list(userId, filters) {
  const { where, params } = buildWhere(userId, filters);
  const offset = (filters.page - 1) * filters.limit;
  const [data, count] = await Promise.all([
    query(
      `${SELECT} WHERE ${where} ORDER BY ${ORDER_BY[filters.sort] || ORDER_BY.date_desc}
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, filters.limit, offset],
    ),
    query(`SELECT COUNT(*) AS total FROM transactions t JOIN categories c ON c.id = t.category_id WHERE ${where}`, params),
  ]);
  return { rows: data.rows, total: count.rows[0].total };
}

async function findById(userId, id) {
  const { rows } = await query(`${SELECT} WHERE t.id = $1 AND t.user_id = $2`, [id, userId]);
  return rows[0] || null;
}

async function create(userId, tx, db = { query }) {
  const { rows } = await db.query(
    `INSERT INTO transactions (user_id, category_id, amount, type, method, note, occurred_on, recurring_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [userId, tx.categoryId, tx.amount, tx.type, tx.method, tx.note, tx.occurredOn, tx.recurringId ?? null],
  );
  return rows[0].id;
}

async function update(userId, id, tx) {
  const { rowCount } = await query(
    `UPDATE transactions
     SET category_id = $3, amount = $4, type = $5, method = $6, note = $7, occurred_on = $8, updated_at = now()
     WHERE id = $1 AND user_id = $2`,
    [id, userId, tx.categoryId, tx.amount, tx.type, tx.method, tx.note, tx.occurredOn],
  );
  return rowCount > 0;
}

async function remove(userId, id) {
  const { rowCount } = await query('DELETE FROM transactions WHERE id = $1 AND user_id = $2', [id, userId]);
  return rowCount > 0;
}

/** Rows for CSV export (optionally limited to one month). */
async function exportRows(userId, range) {
  const params = [userId];
  let where = 't.user_id = $1';
  if (range) {
    params.push(range.start, range.next);
    where += ' AND t.occurred_on >= $2 AND t.occurred_on < $3';
  }
  const { rows } = await query(
    `SELECT t.occurred_on AS date, t.type, c.name AS category, t.amount, t.method, t.note
     FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE ${where} ORDER BY t.occurred_on DESC, t.id DESC`,
    params,
  );
  return rows;
}

module.exports = { list, findById, create, update, remove, exportRows, likeEscape, ORDER_BY };
