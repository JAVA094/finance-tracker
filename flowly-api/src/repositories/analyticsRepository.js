'use strict';
/**
 * Reports page analytics. Every query:
 *  - is parameterised and filtered by the verified user_id,
 *  - excludes debt / savings transfers (NOT is_transfer),
 *  - works on half-open DATE ranges [start, next) so day buckets never shift with a time zone
 *    (occurred_on is the user's own calendar day, chosen in their time zone by the client).
 */
const { query } = require('../db/pool');

const EXP = `t.user_id = $1 AND NOT t.is_transfer AND t.occurred_on >= $2 AND t.occurred_on < $3`;

async function totals(userId, start, next) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'income'), 0)  AS income,
            COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'expense'), 0) AS expense,
            COUNT(*) AS count,
            COUNT(*) FILTER (WHERE t.type = 'expense') AS "expenseCount",
            COALESCE(MAX(t.amount) FILTER (WHERE t.type = 'expense'), 0) AS "maxExpense"
     FROM transactions t WHERE ${EXP}`,
    [userId, start, next],
  );
  return rows[0];
}

/** Every day of [start, next) with income / expense (empty days = 0). */
async function daily(userId, start, next) {
  const { rows } = await query(
    `SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
            COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'income'), 0)  AS income,
            COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'expense'), 0) AS expense,
            COUNT(t.id) FILTER (WHERE t.type = 'expense') AS count
     FROM (SELECT ($2::date + n) AS day FROM generate_series(0, ($3::date - $2::date) - 1) AS n) AS d
     LEFT JOIN transactions t ON t.user_id = $1 AND t.occurred_on = d.day AND NOT t.is_transfer
     GROUP BY d.day ORDER BY d.day`,
    [userId, start, next],
  );
  return rows;
}

/** Per category: total, number of transactions (type = expense | income). */
async function byCategory(userId, start, next, type) {
  const { rows } = await query(
    `SELECT c.id, c.name, c.emoji, c.color, SUM(t.amount) AS total, COUNT(*) AS count
     FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE ${EXP} AND t.type = $4
     GROUP BY c.id ORDER BY total DESC, c.name`,
    [userId, start, next, type],
  );
  return rows;
}

/** Monthly totals per category over [start, next) (sparklines, income trend). */
async function monthlyByCategory(userId, start, next, type) {
  const { rows } = await query(
    `SELECT t.category_id AS id, to_char(date_trunc('month', t.occurred_on), 'YYYY-MM') AS month, SUM(t.amount) AS total
     FROM transactions t
     WHERE ${EXP} AND t.type = $4
     GROUP BY 1, 2`,
    [userId, start, next, type],
  );
  return rows;
}

/** Spending per ISO weekday (1 = Mon … 7 = Sun) with the number of such days in the range. */
async function byWeekday(userId, start, next) {
  const { rows } = await query(
    `SELECT EXTRACT(ISODOW FROM d.day)::int AS dow, COUNT(*) AS days, COALESCE(SUM(x.total), 0) AS total
     FROM (SELECT ($2::date + n) AS day FROM generate_series(0, ($3::date - $2::date) - 1) AS n) AS d
     LEFT JOIN (
       SELECT t.occurred_on, SUM(t.amount) AS total FROM transactions t
       WHERE ${EXP} AND t.type = 'expense' GROUP BY t.occurred_on
     ) x ON x.occurred_on = d.day
     GROUP BY 1 ORDER BY 1`,
    [userId, start, next],
  );
  return rows;
}

/** Spending per week of the month: week 1 = days 1–7 … week 5 = days 29–31. */
async function byWeekOfMonth(userId, start, next) {
  const { rows } = await query(
    `SELECT ((EXTRACT(DAY FROM t.occurred_on)::int - 1) / 7) + 1 AS week, SUM(t.amount) AS total, COUNT(*) AS count
     FROM transactions t WHERE ${EXP} AND t.type = 'expense'
     GROUP BY 1 ORDER BY 1`,
    [userId, start, next],
  );
  return rows;
}

async function byMethod(userId, start, next) {
  const { rows } = await query(
    `SELECT t.method, SUM(t.amount) AS total, COUNT(*) AS count
     FROM transactions t WHERE ${EXP} AND t.type = 'expense'
     GROUP BY 1 ORDER BY total DESC`,
    [userId, start, next],
  );
  return rows;
}

async function topExpenses(userId, start, next, limit = 5) {
  const { rows } = await query(
    `SELECT t.id, t.amount, t.note, t.method, to_char(t.occurred_on, 'YYYY-MM-DD') AS "occurredOn",
            c.id AS "categoryId", c.name AS "categoryName", c.emoji AS "categoryEmoji", c.color AS "categoryColor"
     FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE ${EXP} AND t.type = 'expense'
     ORDER BY t.amount DESC, t.occurred_on DESC, t.id DESC LIMIT $4`,
    [userId, start, next, limit],
  );
  return rows;
}

/** Notes ("merchants") by total spent, case- and space-insensitive. */
async function topNotes(userId, start, next, limit = 5) {
  const { rows } = await query(
    `SELECT MIN(btrim(t.note)) AS label, SUM(t.amount) AS total, COUNT(*) AS count
     FROM transactions t
     WHERE ${EXP} AND t.type = 'expense' AND t.note IS NOT NULL AND btrim(t.note) <> ''
     GROUP BY lower(btrim(t.note))
     ORDER BY total DESC, label LIMIT $4`,
    [userId, start, next, limit],
  );
  return rows;
}

/** Budgets of the months that touch the range vs what was spent in the range. */
async function budgetsVsActual(userId, start, next) {
  const { rows } = await query(
    `SELECT c.id, c.name, c.emoji, c.color, SUM(b.limit_amount) AS "limit", COUNT(*) AS months,
            (SELECT COALESCE(SUM(t.amount), 0) FROM transactions t
              WHERE ${EXP} AND t.type = 'expense' AND t.category_id = c.id) AS spent
     FROM budgets b JOIN categories c ON c.id = b.category_id
     WHERE b.user_id = $1 AND b.month >= date_trunc('month', $2::date) AND b.month < $3
     GROUP BY c.id`,
    [userId, start, next],
  );
  return rows;
}

async function recurringRules(userId) {
  const { rows } = await query(
    `SELECT r.id, r.type, r.amount, r.method, r.note, r.frequency, to_char(r.next_run, 'YYYY-MM-DD') AS "nextRun",
            c.name AS "categoryName", c.emoji AS "categoryEmoji", c.color AS "categoryColor"
     FROM recurring_rules r JOIN categories c ON c.id = r.category_id
     WHERE r.user_id = $1 AND r.active
     ORDER BY r.type DESC, r.amount DESC`,
    [userId],
  );
  return rows;
}

/** What recurring rules actually charged in the range. */
async function recurringSpent(userId, start, next) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(t.amount), 0) AS total, COUNT(*) AS count
     FROM transactions t WHERE ${EXP} AND t.type = 'expense' AND t.recurring_id IS NOT NULL`,
    [userId, start, next],
  );
  return rows[0];
}

// ---------------------------------------------------------------- one day (Spending calendar)
// The day is the user's own calendar day: occurred_on is a DATE picked in their time zone, so
// no conversion happens there. Only the optional clock "time" is derived from created_at in
// the user's IANA time zone ($3), and shown only when the entry was logged on that same day.
const TIME_OF_DAY = `CASE WHEN (t.created_at AT TIME ZONE $3)::date = t.occurred_on
                          THEN to_char(t.created_at AT TIME ZONE $3, 'HH24:MI') END AS time`;

/**
 * Expenses of ONE day, ranked on the server: amount DESC, ties = newer first
 * (created_at DESC, id DESC). rank and sharePercent come from window functions.
 */
async function dayExpenses(userId, date, tz) {
  const { rows } = await query(
    `SELECT t.id, t.amount, t.note, t.method,
            COALESCE(NULLIF(btrim(t.note), ''), c.name) AS title,
            c.id AS "categoryId", c.name AS "categoryName", c.emoji AS "categoryEmoji", c.color AS "categoryColor",
            (t.recurring_id IS NOT NULL) AS "isRecurring",
            ${TIME_OF_DAY},
            ROW_NUMBER() OVER w AS rank,
            ROUND(t.amount * 100 / NULLIF(SUM(t.amount) OVER (), 0), 1) AS "sharePercent"
     FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE t.user_id = $1 AND t.occurred_on = $2 AND t.type = 'expense' AND NOT t.is_transfer
     WINDOW w AS (ORDER BY t.amount DESC, t.created_at DESC, t.id DESC)
     ORDER BY rank`,
    [userId, date, tz],
  );
  return rows;
}

/** Income of the day (transfers excluded). */
async function dayIncome(userId, date) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(t.amount), 0) AS total, COUNT(*) AS count
     FROM transactions t
     WHERE t.user_id = $1 AND t.occurred_on = $2 AND t.type = 'income' AND NOT t.is_transfer`,
    [userId, date],
  );
  return rows[0];
}

/** Debt / savings moves of the day: listed separately, never counted. */
async function daySystem(userId, date, tz) {
  const { rows } = await query(
    `SELECT t.id, t.type, t.amount, t.note, t.method,
            COALESCE(NULLIF(btrim(t.note), ''), c.name) AS title,
            c.id AS "categoryId", c.name AS "categoryName", c.emoji AS "categoryEmoji", c.color AS "categoryColor",
            t.debt_id AS "debtId", d.direction AS "debtDirection", d.person_name AS "debtPerson",
            t.goal_contribution_id AS "goalContributionId", gc.goal_id AS "goalId",
            gc.type AS "goalContributionType", g.title AS "goalTitle",
            ${TIME_OF_DAY}
     FROM transactions t
     JOIN categories c ON c.id = t.category_id
     LEFT JOIN debts d ON d.id = t.debt_id AND d.user_id = t.user_id
     LEFT JOIN goal_contributions gc ON gc.id = t.goal_contribution_id AND gc.user_id = t.user_id
     LEFT JOIN goals g ON g.id = gc.goal_id AND g.user_id = t.user_id
     WHERE t.user_id = $1 AND t.occurred_on = $2 AND t.is_transfer
     ORDER BY t.amount DESC, t.created_at DESC, t.id DESC`,
    [userId, date, tz],
  );
  return rows;
}

/** The day's expenses per category, with share of the day's total. */
async function dayCategories(userId, date) {
  const { rows } = await query(
    `SELECT c.id, c.name, c.emoji, c.color, SUM(t.amount) AS amount, COUNT(*) AS count,
            ROUND(SUM(t.amount) * 100 / NULLIF(SUM(SUM(t.amount)) OVER (), 0), 1) AS "sharePercent"
     FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE t.user_id = $1 AND t.occurred_on = $2 AND t.type = 'expense' AND NOT t.is_transfer
     GROUP BY c.id ORDER BY amount DESC, c.name`,
    [userId, date],
  );
  return rows;
}

module.exports = {
  totals, daily, byCategory, monthlyByCategory, byWeekday, byWeekOfMonth, byMethod,
  topExpenses, topNotes, budgetsVsActual, recurringRules, recurringSpent,
  dayExpenses, dayIncome, daySystem, dayCategories,
};

