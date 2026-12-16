'use strict';
const { query } = require('../db/pool');

async function listWithSpent(userId, monthStart) {
  const { rows } = await query(
    `SELECT b.id, b.category_id AS "categoryId", to_char(b.month, 'YYYY-MM') AS month,
            b.limit_amount AS "limitAmount",
            c.name AS "categoryName", c.emoji AS "categoryEmoji", c.color AS "categoryColor",
            COALESCE((
              SELECT SUM(t.amount) FROM transactions t
              WHERE t.user_id = b.user_id AND t.category_id = b.category_id AND t.type = 'expense' AND NOT t.is_transfer
                AND t.occurred_on >= b.month AND t.occurred_on < (b.month + INTERVAL '1 month')
            ), 0) AS spent
     FROM budgets b JOIN categories c ON c.id = b.category_id
     WHERE b.user_id = $1 AND b.month = $2
     ORDER BY c.name`,
    [userId, monthStart],
  );
  return rows;
}

/** Insert or update; "inserted" tells the controller whether to answer 201 or 200. */
async function upsert(userId, { categoryId, monthStart, limitAmount }) {
  const { rows } = await query(
    `INSERT INTO budgets (user_id, category_id, month, limit_amount) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, category_id, month) DO UPDATE SET limit_amount = EXCLUDED.limit_amount
     RETURNING id, (xmax = 0) AS inserted`,
    [userId, categoryId, monthStart, limitAmount],
  );
  return rows[0];
}

async function remove(userId, id) {
  const { rowCount } = await query('DELETE FROM budgets WHERE id = $1 AND user_id = $2', [id, userId]);
  return rowCount > 0;
}

module.exports = { listWithSpent, upsert, remove };
