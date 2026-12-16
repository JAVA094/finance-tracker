'use strict';
const AppError = require('../utils/AppError');
const { withTransaction } = require('../db/pool');
const repo = require('../repositories/recurringRepository');
const txRepo = require('../repositories/transactionRepository');
const { assertUsable } = require('./categoryService');
const { toIsoDate, recurrenceDate } = require('../utils/dates');

const MAX_RUNS_PER_SYNC = 500;

/**
 * Materialises due recurring transactions (lazy scheduling — no cron needed,
 * which suits free-tier hosts that sleep). Runs inside one transaction with
 * row locks, so concurrent requests can never create duplicates.
 */
async function syncDue(userId, today = toIsoDate(new Date())) {
  if (!(await repo.hasDue(userId, today))) return 0;
  return withTransaction(async (client) => {
    const due = await repo.lockDue(client, userId, today);
    let created = 0;
    for (const rule of due) {
      let runs = rule.runsCount;
      let next = rule.nextRun;
      let guard = 0;
      while (next <= today && guard < MAX_RUNS_PER_SYNC) {
        await txRepo.create(
          userId,
          { ...rule, occurredOn: next, recurringId: rule.id },
          client,
        );
        runs += 1;
        guard += 1;
        created += 1;
        next = recurrenceDate(rule.startDate, rule.frequency, runs);
      }
      await repo.advance(client, rule.id, runs, next);
    }
    return created;
  });
}

const list = (userId) => repo.list(userId);

async function create(userId, data) {
  await assertUsable(userId, data.categoryId, data.type);
  const id = await repo.create(userId, data);
  await syncDue(userId);
  return repo.findById(userId, id);
}

async function setActive(userId, id, active) {
  if (!(await repo.setActive(userId, id, active))) throw AppError.notFound('Recurring rule');
  if (active) await syncDue(userId);
  return repo.findById(userId, id);
}

async function remove(userId, id) {
  if (!(await repo.remove(userId, id))) throw AppError.notFound('Recurring rule');
}

module.exports = { syncDue, list, create, setActive, remove };
