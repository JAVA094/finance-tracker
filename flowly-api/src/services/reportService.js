'use strict';
const repo = require('../repositories/reportRepository');
const txRepo = require('../repositories/transactionRepository');
const goalService = require('./goalService');
const { syncDue } = require('./recurringService');
const AppError = require('../utils/AppError');
const categoryRepo = require('../repositories/categoryRepository');
const budgetService = require('./budgetService');
const { monthRange, shiftMonth, toIsoDate, computeStreak, monthOf, monthProgress, addDays } = require('../utils/dates');
const { round2, budgetPercent, budgetStatus } = require('../utils/money');
const { toCsv } = require('../utils/csv');

const withShare = (rows, total) =>
  rows.map((r) => ({ ...r, share: total > 0 ? Math.round((r.total / total) * 1000) / 10 : 0 }));

/** % change vs a previous value; null when there is nothing to compare with. */
const pctChange = (cur, before) => (before > 0 ? Math.round(((cur - before) / before) * 1000) / 10 : null);

/** Monthly report: totals, top categories, daily series and change vs previous month. */
async function summary(userId, month) {
  await syncDue(userId);
  const { start, next } = monthRange(month);
  const prev = monthRange(shiftMonth(month, -1));
  const [totals, prevTotals, expenseCats, incomeCats, daily, prevExpenseCats] = await Promise.all([
    repo.totals(userId, start, next),
    repo.totals(userId, prev.start, prev.next),
    repo.byCategory(userId, start, next, 'expense'),
    repo.byCategory(userId, start, next, 'income'),
    repo.daily(userId, start, next),
    repo.byCategory(userId, prev.start, prev.next, 'expense'),
  ]);
  const prevByCat = new Map(prevExpenseCats.map((c) => [c.id, c.total]));
  return {
    month,
    totals: {
      income: totals.income,
      expense: totals.expense,
      net: round2(totals.income - totals.expense),
      count: totals.count,
      savingsRate: totals.income > 0 ? Math.round(((totals.income - totals.expense) / totals.income) * 1000) / 10 : null,
    },
    previous: { income: prevTotals.income, expense: prevTotals.expense },
    change: { income: pctChange(totals.income, prevTotals.income), expense: pctChange(totals.expense, prevTotals.expense) },
    // Each category also carries last month's total and the % change (for the dashboard detail view)
    topCategories: withShare(expenseCats, totals.expense).map((c) => {
      const previous = prevByCat.get(c.id) || 0;
      return { ...c, previous, change: pctChange(c.total, previous) };
    }),
    incomeCategories: withShare(incomeCats, totals.income),
    daily,
  };
}

/** Everything the bento dashboard needs in one round trip. */
async function dashboard(userId, { month, today } = {}) {
  await syncDue(userId);
  const todayIso = today || toIsoDate(new Date());
  const m = month || monthOf(todayIso);
  const { start, next } = monthRange(m);
  const trendStart = monthRange(shiftMonth(m, -5)).start;
  const [balance, totals, byCategory, trend, dates, budget, recent, goals] = await Promise.all([
    repo.balance(userId),
    repo.totals(userId, start, next),
    repo.byCategory(userId, start, next, 'expense'),
    repo.monthlyTrend(userId, trendStart, next),
    repo.loggedDates(userId, todayIso),
    repo.budgetTotals(userId, start),
    txRepo.list(userId, { page: 1, limit: 5, sort: 'date_desc' }),
    goalService.list(userId),
  ]);
  const budgetPct = budgetPercent(budget.spent, budget.limit);
  return {
    month: m,
    balance,
    totals: { income: totals.income, expense: totals.expense, net: round2(totals.income - totals.expense), count: totals.count },
    byCategory: withShare(byCategory, totals.expense),
    trend,
    streak: { days: computeStreak(dates, todayIso), loggedToday: dates[0] === todayIso },
    budget: { ...budget, percent: budgetPct, status: budgetStatus(budgetPct) },
    recent: recent.rows,
    goals: goals.slice(0, 3),
  };
}

/** CSV of one month, of an inclusive [from, to] range, or of everything. */
async function exportCsv(userId, month, range = null) {
  const span = range ? { start: range.from, next: addDays(range.to, 1) } : month ? monthRange(month) : null;
  const rows = await txRepo.exportRows(userId, span);
  return toCsv(rows, [
    { key: 'date', header: 'Date' },
    { key: 'type', header: 'Type' },
    { key: 'category', header: 'Category', text: true },
    { key: 'amount', header: 'Amount' },
    { key: 'method', header: 'Method' },
    { key: 'note', header: 'Note', text: true },
  ]);
}

/**
 * Monthly budget detail: totals, run-rate insights and per-category progress.
 * - avgDaily   = spent in budgeted categories ÷ days elapsed (incl. today)
 * - safeDaily  = remaining budget ÷ days left (incl. today); 0 when already over
 * - forecast   = avgDaily × days in month (straight-line projection)
 */
async function budgetDetail(userId, { month, today } = {}) {
  await syncDue(userId);
  const todayIso = today || toIsoDate(new Date());
  const m = month || monthOf(todayIso);
  const { start, next } = monthRange(m);
  const [categories, totals] = await Promise.all([budgetService.list(userId, m), repo.totals(userId, start, next)]);
  const limit = round2(categories.reduce((s, b) => s + b.limitAmount, 0));
  const spent = round2(categories.reduce((s, b) => s + b.spent, 0));
  const remaining = round2(limit - spent);
  const percent = budgetPercent(spent, limit);
  const days = monthProgress(m, todayIso);
  const avgDaily = days.elapsed > 0 ? round2(spent / days.elapsed) : 0;
  const forecast = days.left === 0 ? spent : round2(avgDaily * days.total);
  return {
    month: m,
    limit,
    spent,
    remaining,
    percent,
    status: budgetStatus(percent),
    days,
    avgDaily,
    safeDaily: days.left > 0 ? round2(Math.max(0, remaining) / days.left) : null,
    forecast,
    forecastOver: round2(Math.max(0, forecast - limit)),
    unbudgetedSpent: round2(Math.max(0, totals.expense - spent)),
    categories: [...categories].sort((a, b) => b.percent - a.percent),
  };
}

/** One category in one month: totals, change vs previous month and its latest transactions. */
async function categoryDetail(userId, categoryId, month) {
  const category = await categoryRepo.findById(userId, categoryId);
  if (!category) throw AppError.notFound('Category');
  const { start, next } = monthRange(month);
  const prev = monthRange(shiftMonth(month, -1));
  const [cur, before, list] = await Promise.all([
    repo.categoryTotal(userId, categoryId, start, next),
    repo.categoryTotal(userId, categoryId, prev.start, prev.next),
    txRepo.list(userId, { categoryId, from: start, to: addDays(next, -1), page: 1, limit: 20, sort: 'date_desc' }),
  ]);
  return {
    month,
    category,
    total: cur.total,
    count: cur.count,
    previous: before.total,
    change: pctChange(cur.total, before.total),
    transactions: list.rows,
  };
}

module.exports = { summary, dashboard, exportCsv, budgetDetail, categoryDetail };
