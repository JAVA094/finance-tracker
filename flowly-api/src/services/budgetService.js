'use strict';
const AppError = require('../utils/AppError');
const repo = require('../repositories/budgetRepository');
const { assertUsable } = require('./categoryService');
const { budgetPercent, budgetStatus } = require('../utils/money');

const toMonthStart = (month) => `${month}-01`;

async function list(userId, month) {
  const rows = await repo.listWithSpent(userId, toMonthStart(month));
  return rows.map((b) => {
    const percent = budgetPercent(b.spent, b.limitAmount);
    return { ...b, percent, status: budgetStatus(percent), remaining: Math.round((b.limitAmount - b.spent) * 100) / 100 };
  });
}

async function upsert(userId, { categoryId, month, limitAmount }) {
  await assertUsable(userId, categoryId, 'expense');
  const { id, inserted } = await repo.upsert(userId, { categoryId, monthStart: toMonthStart(month), limitAmount });
  const budget = (await list(userId, month)).find((b) => b.id === id);
  return { budget, created: inserted };
}

async function remove(userId, id) {
  if (!(await repo.remove(userId, id))) throw AppError.notFound('Budget');
}

module.exports = { list, upsert, remove };
