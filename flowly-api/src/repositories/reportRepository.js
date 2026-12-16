'use strict';
const { query } = require('../db/pool');

async function totals(userId, start, next) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(amount) FILTER (WHERE type = 'income'), 0)  AS income,
            COALESCE(SUM(amount) FILTER (WHERE type = 'expense'), 0) AS expense,
            COUNT(*) AS count
     FROM transactions WHERE user_id = $1 AND NOT is_transfer AND occurred_on >= $2 AND occurred_on < $3`,
    [userId, start, next],
  );
  return rows[0];
}

/** Monthly spending (or income) by category — the key analytics query. */
async function byCategory(userId, start, next, type = 'expense') {
  const { rows } = await query(
    `SELECT c.id, c.name, c.emoji, c.color, SUM(t.amount) AS total, COUNT(*) AS count
     FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE t.user_id = $1 AND t.type = $4 AND NOT t.is_transfer
       AND t.occurred_on >= $2 AND t.occurred_on < $3
     GROUP BY c.id ORDER BY total DESC`,
    [userId, start, next, type],
  );
  return rows;
}

async function daily(userId, start, next) {
  const { rows } = await query(
    // Plain DATE arithmetic (no timestamptz) so day buckets never shift with the
    // session TimeZone; every day of the month is returned, empty days as 0.
    `SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
            COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'income'), 0)  AS income,
            COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'expense'), 0) AS expense
     FROM (SELECT ($2::date + n) AS day FROM generate_series(0, ($3::date - $2::date) - 1) AS n) AS d
     LEFT JOIN transactions t ON t.user_id = $1 AND t.occurred_on = d.day AND NOT t.is_transfer
     GROUP BY d.day ORDER BY d.day`,
    [userId, start, next],
  );
  return rows;
}

/** Income and expense per month for [startMonth, endMonthExclusive). */
async function monthlyTrend(userId, start, next) {
  const { rows } = await query(
    `SELECT to_char(m, 'YYYY-MM') AS month,
            COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'income'), 0)  AS income,
            COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'expense'), 0) AS expense
     FROM (SELECT ($2::date + make_interval(months => n))::date AS m
           FROM generate_series(0, ((EXTRACT(YEAR FROM age($3::date, $2::date)) * 12 + EXTRACT(MONTH FROM age($3::date, $2::date)))::int) - 1) AS n) AS months
     LEFT JOIN transactions t
       ON t.user_id = $1 AND NOT t.is_transfer AND t.occurred_on >= m AND t.occurred_on < (m + INTERVAL '1 month')::date
     GROUP BY m ORDER BY m`,
    [userId, start, next],
  );
  return rows;
}

async function balance(userId) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE -amount END), 0) AS balance
     FROM transactions WHERE user_id = $1`,
    [userId],
  );
  return rows[0].balance;
}

async function loggedDates(userId, today) {
  const { rows } = await query(
    `SELECT DISTINCT occurred_on AS d FROM transactions
     WHERE user_id = $1 AND occurred_on <= $2 AND occurred_on > ($2::date - 400)
     ORDER BY d DESC`,
    [userId, today],
  );
  return rows.map((r) => r.d);
}

async function budgetTotals(userId, monthStart) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(b.limit_amount), 0) AS "limit",
            COALESCE(SUM((
              SELECT COALESCE(SUM(t.amount), 0) FROM transactions t
              WHERE t.user_id = b.user_id AND t.category_id = b.category_id AND t.type = 'expense' AND NOT t.is_transfer
                AND t.occurred_on >= b.month AND t.occurred_on < b.month + INTERVAL '1 month'
            )), 0) AS spent,
            COUNT(*) AS count
     FROM budgets b WHERE b.user_id = $1 AND b.month = $2`,
    [userId, monthStart],
  );
  return rows[0];
}

/** Total and count for ONE category in [start, next). */
async function categoryTotal(userId, categoryId, start, next) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
     FROM transactions WHERE user_id = $1 AND category_id = $2 AND NOT is_transfer AND occurred_on >= $3 AND occurred_on < $4`,
    [userId, categoryId, start, next],
  );
  return rows[0];
}

module.exports = { categoryTotal, totals, byCategory, daily, monthlyTrend, balance, loggedDates, budgetTotals };
