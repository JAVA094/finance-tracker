'use strict';
// SQL for debts, payments and their linked transactions. Every query is scoped by user_id.
const { query } = require('../db/pool');

const COLS = `d.id, d.person_name AS "personName", d.direction, d.amount, d.paid_amount AS "paidAmount",
              (d.amount - d.paid_amount) AS remaining, d.note, d.given_on AS "givenOn", d.due_date AS "dueDate",
              d.status, d.record_in_balance AS "recordInBalance", d.created_at AS "createdAt", d.updated_at AS "updatedAt"`;

async function list(userId, { status, direction } = {}) {
  const params = [userId];
  const where = ['d.user_id = $1'];
  if (status) {
    params.push(status);
    where.push(`d.status = $${params.length}`);
  }
  if (direction) {
    params.push(direction);
    where.push(`d.direction = $${params.length}`);
  }
  const { rows } = await query(
    `SELECT ${COLS},
            (SELECT COUNT(*) FROM debt_payments p WHERE p.debt_id = d.id) AS "paymentsCount"
     FROM debts d WHERE ${where.join(' AND ')}
     ORDER BY d.status, lower(d.person_name), d.due_date NULLS LAST, d.id DESC`,
    params,
  );
  return rows;
}

async function findById(userId, id, db = { query }) {
  const { rows } = await db.query(`SELECT ${COLS} FROM debts d WHERE d.id = $1 AND d.user_id = $2`, [id, userId]);
  return rows[0] || null;
}

/** Row lock: concurrent payments on the same debt are serialised (no double-spend of "remaining"). */
async function lock(client, userId, id) {
  const { rows } = await client.query(`SELECT ${COLS} FROM debts d WHERE d.id = $1 AND d.user_id = $2 FOR UPDATE`, [id, userId]);
  return rows[0] || null;
}

async function payments(userId, debtId) {
  const { rows } = await query(
    `SELECT p.id, p.amount, p.paid_on AS "paidOn", p.note, p.created_at AS "createdAt",
            (t.id IS NOT NULL) AS "inBalance"
     FROM debt_payments p
     LEFT JOIN transactions t ON t.debt_payment_id = p.id AND t.user_id = p.user_id
     WHERE p.debt_id = $1 AND p.user_id = $2
     ORDER BY p.paid_on DESC, p.id DESC`,
    [debtId, userId],
  );
  return rows;
}

async function insert(client, userId, d) {
  const { rows } = await client.query(
    `INSERT INTO debts (user_id, person_name, direction, amount, note, given_on, due_date, record_in_balance)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [userId, d.personName, d.direction, d.amount, d.note, d.givenOn, d.dueDate, d.recordInBalance],
  );
  return rows[0].id;
}

/** Updates the editable fields and re-derives status, all in SQL (exact NUMERIC comparison). */
async function update(client, userId, id, d) {
  await client.query(
    `UPDATE debts
     SET person_name = $3, direction = $4, amount = $5, note = $6, given_on = $7, due_date = $8,
         record_in_balance = $9,
         status = CASE WHEN paid_amount = $5::numeric THEN 'settled' ELSE 'open' END,
         updated_at = now()
     WHERE id = $1 AND user_id = $2`,
    [id, userId, d.personName, d.direction, d.amount, d.note, d.givenOn, d.dueDate, d.recordInBalance],
  );
}

/** True when adding `amount` would push paid_amount above the debt amount (NUMERIC compare, no floats). */
async function wouldOverpay(client, id, amount) {
  const { rows } = await client.query('SELECT (paid_amount + $2::numeric) > amount AS over FROM debts WHERE id = $1', [id, amount]);
  return rows[0].over;
}

/** True when the new principal is below what has already been repaid. */
async function amountBelowPaid(client, id, amount) {
  const { rows } = await client.query('SELECT $2::numeric < paid_amount AS below FROM debts WHERE id = $1', [id, amount]);
  return rows[0].below;
}

/** paid_amount is always recalculated from the payments table; status follows it. */
async function recalc(client, id) {
  await client.query(
    `UPDATE debts d
     SET paid_amount = s.total,
         status = CASE WHEN s.total = d.amount THEN 'settled' ELSE 'open' END,
         updated_at = now()
     FROM (SELECT COALESCE(SUM(amount), 0) AS total FROM debt_payments WHERE debt_id = $1) s
     WHERE d.id = $1`,
    [id],
  );
}

async function remove(client, userId, id) {
  const { rowCount } = await client.query('DELETE FROM debts WHERE id = $1 AND user_id = $2', [id, userId]);
  return rowCount > 0;
}

async function insertPayment(client, userId, debtId, p) {
  const { rows } = await client.query(
    `INSERT INTO debt_payments (debt_id, user_id, amount, paid_on, note) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [debtId, userId, p.amount, p.paidOn, p.note],
  );
  return rows[0].id;
}

async function removePayment(client, userId, debtId, paymentId) {
  const { rowCount } = await client.query('DELETE FROM debt_payments WHERE id = $1 AND debt_id = $2 AND user_id = $3', [
    paymentId,
    debtId,
    userId,
  ]);
  return rowCount > 0;
}

async function countPayments(client, debtId) {
  const { rows } = await client.query('SELECT COUNT(*) AS n FROM debt_payments WHERE debt_id = $1', [debtId]);
  return rows[0].n;
}

// ---- linked transactions ------------------------------------------------------
async function principalTx(client, userId, debtId) {
  const { rows } = await client.query(
    'SELECT id FROM transactions WHERE user_id = $1 AND debt_id = $2 AND debt_payment_id IS NULL',
    [userId, debtId],
  );
  return rows[0] || null;
}

async function insertTx(client, userId, t) {
  await client.query(
    `INSERT INTO transactions (user_id, category_id, amount, type, method, note, occurred_on, debt_id, debt_payment_id)
     VALUES ($1, $2, $3, $4, 'cash', $5, $6, $7, $8)`,
    [userId, t.categoryId, t.amount, t.type, t.note, t.occurredOn, t.debtId, t.debtPaymentId ?? null],
  );
}

async function updateTx(client, userId, txId, t) {
  await client.query(
    `UPDATE transactions SET category_id = $3, amount = $4, type = $5, note = $6, occurred_on = $7, updated_at = now()
     WHERE id = $1 AND user_id = $2`,
    [txId, userId, t.categoryId, t.amount, t.type, t.note, t.occurredOn],
  );
}

async function deleteTx(client, userId, txId) {
  await client.query('DELETE FROM transactions WHERE id = $1 AND user_id = $2', [txId, userId]);
}

/** Totals of what is still outstanding (open debts only). */
async function summary(userId) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(amount - paid_amount) FILTER (WHERE direction = 'borrowed' AND status = 'open'), 0) AS "iOwe",
            COALESCE(SUM(amount - paid_amount) FILTER (WHERE direction = 'lent' AND status = 'open'), 0)     AS "owedToMe",
            COUNT(*) FILTER (WHERE status = 'open') AS "openCount",
            COUNT(*) FILTER (WHERE status = 'settled') AS "settledCount",
            COUNT(*) FILTER (WHERE status = 'open' AND due_date < $2::date) AS "overdueCount",
            COUNT(DISTINCT lower(person_name)) FILTER (WHERE status = 'open') AS "peopleCount"
     FROM debts WHERE user_id = $1`,
    [userId, new Date().toISOString().slice(0, 10)],
  );
  return rows[0];
}

module.exports = {
  list,
  findById,
  lock,
  payments,
  insert,
  update,
  wouldOverpay,
  amountBelowPaid,
  recalc,
  remove,
  insertPayment,
  removePayment,
  countPayments,
  principalTx,
  insertTx,
  updateTx,
  deleteTx,
  summary,
};
