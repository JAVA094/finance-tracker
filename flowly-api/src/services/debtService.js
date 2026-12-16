'use strict';
/**
 * Debts: money I lent (they owe me) and money I borrowed (I owe them).
 *
 * Balance rules — every action runs in ONE database transaction:
 *   add "lent"            → EXPENSE transaction (money leaves my balance)
 *   add "borrowed"        → INCOME transaction  (money enters my balance)
 *   payment on "lent"     → INCOME  (friend pays me back)
 *   payment on "borrowed" → EXPENSE (I repay)
 * "recordInBalance = false" skips the balance entry (for old debts).
 * Linked transactions carry debt_id / debt_payment_id and are excluded from
 * spending analytics and budgets, so lending money never counts as "spending".
 */
const AppError = require('../utils/AppError');
const { withTransaction } = require('../db/pool');
const repo = require('../repositories/debtRepository');
const categories = require('../repositories/categoryRepository');

const principalType = (direction) => (direction === 'lent' ? 'expense' : 'income');
const paymentType = (direction) => (direction === 'lent' ? 'income' : 'expense');
const principalNote = (d) => `${d.direction === 'lent' ? 'Lent to' : 'Borrowed from'} ${d.personName}${d.note ? ` · ${d.note}` : ''}`.slice(0, 200);
const paymentNote = (d, p) => `${d.direction === 'lent' ? 'Repaid by' : 'Repaid to'} ${d.personName}${p.note ? ` · ${p.note}` : ''}`.slice(0, 200);

async function categoryFor(client, userId, type) {
  const id = await categories.systemDebtCategoryId(client, userId, type);
  if (!id) throw new Error('System "Debt / Loan" category is missing'); // migration 003 guarantees it
  return id;
}

/** Creates, updates or removes the principal transaction so it always mirrors the debt. */
async function syncPrincipalTx(client, userId, debtId, d) {
  const existing = await repo.principalTx(client, userId, debtId);
  if (!d.recordInBalance) {
    if (existing) await repo.deleteTx(client, userId, existing.id);
    return;
  }
  const type = principalType(d.direction);
  const tx = {
    categoryId: await categoryFor(client, userId, type),
    amount: d.amount,
    type,
    note: principalNote(d),
    occurredOn: d.givenOn,
    debtId,
  };
  if (existing) await repo.updateTx(client, userId, existing.id, tx);
  else await repo.insertTx(client, userId, tx);
}

async function get(userId, id) {
  const debt = await repo.findById(userId, id);
  if (!debt) throw AppError.notFound('Debt');
  return { ...debt, payments: await repo.payments(userId, id) };
}

const list = (userId, filters) => repo.list(userId, filters);

async function summary(userId) {
  const s = await repo.summary(userId);
  return { ...s, net: Math.round((s.owedToMe - s.iOwe) * 100) / 100 };
}

async function create(userId, data) {
  const id = await withTransaction(async (client) => {
    const debtId = await repo.insert(client, userId, data);
    await syncPrincipalTx(client, userId, debtId, data);
    return debtId;
  });
  return get(userId, id);
}

async function update(userId, id, data) {
  await withTransaction(async (client) => {
    const current = await repo.lock(client, userId, id);
    if (!current) throw AppError.notFound('Debt');
    if (await repo.amountBelowPaid(client, id, data.amount)) {
      throw AppError.badRequest(
        `Amount can’t be less than what has already been repaid (${current.paidAmount})`,
        [{ field: 'amount', issue: 'is less than the repaid amount' }],
        'AMOUNT_BELOW_PAID',
      );
    }
    if (data.direction !== current.direction && (await repo.countPayments(client, id)) > 0) {
      throw AppError.badRequest(
        'Direction can’t change after payments were recorded — delete the payments first',
        [{ field: 'direction', issue: 'is locked because payments exist' }],
        'DIRECTION_LOCKED',
      );
    }
    if (data.givenOn > (data.dueDate || data.givenOn)) {
      throw AppError.badRequest('Due date must be on or after the date given', [{ field: 'dueDate', issue: 'is before the date given' }]);
    }
    await repo.update(client, userId, id, data);
    await syncPrincipalTx(client, userId, id, data);
  });
  return get(userId, id);
}

async function remove(userId, id) {
  // FK ON DELETE CASCADE removes payments AND every linked transaction in the same statement.
  const ok = await withTransaction((client) => repo.remove(client, userId, id));
  if (!ok) throw AppError.notFound('Debt');
}

async function addPayment(userId, id, p) {
  await withTransaction(async (client) => {
    const debt = await repo.lock(client, userId, id); // serialises concurrent payments
    if (!debt) throw AppError.notFound('Debt');
    if (debt.status === 'settled') throw AppError.badRequest('This debt is already fully repaid', undefined, 'DEBT_SETTLED');
    if (await repo.wouldOverpay(client, id, p.amount)) {
      throw AppError.badRequest(
        `Payment is more than the remaining ${debt.remaining}`,
        [{ field: 'amount', issue: `must not exceed the remaining amount (${debt.remaining})` }],
        'OVERPAYMENT',
      );
    }
    if (p.paidOn < debt.givenOn) {
      throw AppError.badRequest('Payment date is before the debt was given', [{ field: 'paidOn', issue: 'is before the date given' }]);
    }
    const paymentId = await repo.insertPayment(client, userId, id, p);
    if (p.recordInBalance) {
      const type = paymentType(debt.direction);
      await repo.insertTx(client, userId, {
        categoryId: await categoryFor(client, userId, type),
        amount: p.amount,
        type,
        note: paymentNote(debt, p),
        occurredOn: p.paidOn,
        debtId: id,
        debtPaymentId: paymentId,
      });
    }
    await repo.recalc(client, id);
  });
  return get(userId, id);
}

async function removePayment(userId, id, paymentId) {
  await withTransaction(async (client) => {
    const debt = await repo.lock(client, userId, id);
    if (!debt) throw AppError.notFound('Debt');
    // The payment's transaction goes too (FK ON DELETE CASCADE on debt_payment_id).
    if (!(await repo.removePayment(client, userId, id, paymentId))) throw AppError.notFound('Payment');
    await repo.recalc(client, id); // paid_amount recalculated; status returns to "open"
  });
  return get(userId, id);
}

module.exports = { list, get, summary, create, update, remove, addPayment, removePayment };
