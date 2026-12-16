'use strict';
/**
 * Savings goals + contributions (deposits / withdrawals).
 *
 * - saved_amount = Σ deposits − Σ withdrawals, recalculated inside the SAME DB transaction
 *   as every change (row lock on the goal serialises concurrent requests).
 * - Withdrawals can never exceed what is saved (400 INSUFFICIENT_SAVED); deposits may go
 *   above the target (goal "reached", the extra is reported as overTarget).
 * - "Also record in my balance" (default OFF): deposit → EXPENSE, withdrawal → INCOME in the
 *   system "Savings" category. Those transactions are transfers (is_transfer) and are
 *   excluded from spending, income/expense analytics and budgets.
 */
const AppError = require('../utils/AppError');
const { withTransaction } = require('../db/pool');
const repo = require('../repositories/goalRepository');
const categories = require('../repositories/categoryRepository');
const { round2 } = require('../utils/money');

const withProgress = (g) => ({
  ...g,
  // Rounded DOWN below the target, so 99 999 / 100 000 shows 99.9 %, never a misleading 100 %
  percent: g.targetAmount <= 0 ? 0 : g.savedAmount >= g.targetAmount ? 100 : Math.floor((g.savedAmount / g.targetAmount) * 1000) / 10,
  reached: g.savedAmount >= g.targetAmount,
  remaining: round2(Math.max(0, g.targetAmount - g.savedAmount)),
  overTarget: round2(Math.max(0, g.savedAmount - g.targetAmount)),
});

const list = async (userId) => (await repo.list(userId)).map(withProgress);

async function get(userId, id) {
  const goal = await repo.findById(userId, id);
  if (!goal) throw AppError.notFound('Goal');
  return withProgress(goal);
}

const create = async (userId, data) => withProgress(await repo.create(userId, data));

async function update(userId, id, data) {
  const goal = await repo.update(userId, id, data);
  if (!goal) throw AppError.notFound('Goal');
  return withProgress(goal);
}

async function listContributions(userId, goalId) {
  await get(userId, goalId); // 404 for other users' goals
  return repo.listContributions(userId, goalId);
}

/** Adds a deposit or withdrawal. Returns the goal plus justReached / reopened flags. */
async function addContribution(userId, goalId, c) {
  return withTransaction(async (client) => {
    const goal = await repo.findForUpdate(client, userId, goalId);
    if (!goal) throw AppError.notFound('Goal');
    if (c.type === 'withdraw' && (await repo.wouldGoNegative(client, goalId, c.amount))) {
      throw AppError.badRequest(
        `You can withdraw at most ${goal.savedAmount} from this goal`,
        [{ field: 'amount', issue: `must not exceed the saved amount (${goal.savedAmount})` }],
        'INSUFFICIENT_SAVED',
      );
    }
    const wasReached = goal.savedAmount >= goal.targetAmount;
    const contributionId = await repo.insertContribution(client, userId, goalId, c);
    if (c.recordInBalance) {
      const type = c.type === 'deposit' ? 'expense' : 'income';
      const categoryId = await categories.systemCategoryId(client, userId, 'savings', type);
      if (!categoryId) throw new Error('System "Savings" category is missing'); // migration 004 guarantees it
      await repo.insertSavingsTx(client, userId, {
        categoryId,
        amount: c.amount,
        type,
        note: `${c.type === 'deposit' ? 'Saved to' : 'Withdrawn from'} “${goal.title}”${c.note ? ` · ${c.note}` : ''}`.slice(0, 200),
        occurredOn: c.occurredOn,
        contributionId,
      });
    }
    const updated = withProgress(await repo.recalcSaved(client, goalId));
    return { ...updated, contributionId, justReached: !wasReached && updated.reached, reopened: wasReached && !updated.reached };
  });
}

async function removeContribution(userId, goalId, contributionId) {
  return withTransaction(async (client) => {
    const goal = await repo.findForUpdate(client, userId, goalId);
    if (!goal) throw AppError.notFound('Goal');
    const c = await repo.findContribution(client, userId, goalId, contributionId);
    if (!c) throw AppError.notFound('Contribution');
    // Removing a deposit that later withdrawals already used would make the balance negative.
    if (c.type === 'deposit' && (await repo.wouldGoNegative(client, goalId, c.amount))) {
      throw AppError.badRequest(
        'This deposit has already been withdrawn — delete the later withdrawals first',
        undefined,
        'CONTRIBUTION_IN_USE',
      );
    }
    const wasReached = goal.savedAmount >= goal.targetAmount;
    await repo.deleteContribution(client, userId, contributionId); // linked transaction cascades
    const updated = withProgress(await repo.recalcSaved(client, goalId));
    return { ...updated, reopened: wasReached && !updated.reached };
  });
}

/** Legacy PATCH /goals/:id/contribute — now recorded as a contribution too. */
const contribute = (userId, goalId, { amount, action }) =>
  addContribution(userId, goalId, {
    type: action === 'withdraw' ? 'withdraw' : 'deposit',
    amount,
    note: null,
    occurredOn: new Date().toISOString().slice(0, 10),
    recordInBalance: false,
  });

async function remove(userId, id) {
  // contributions and their balance transactions are removed by ON DELETE CASCADE
  if (!(await repo.remove(userId, id))) throw AppError.notFound('Goal');
}

module.exports = { list, get, create, update, contribute, addContribution, listContributions, removeContribution, remove, withProgress };
