'use strict';
/**
 * Reports "overview": everything the Reports page needs for one date range in ONE call.
 *
 * Range rules
 *  - [from, to] inclusive calendar days (the client picks them in the user's time zone and
 *    also sends its local `today`, so "days elapsed" / no-spend days use the user's day).
 *  - Previous period: when the range is whole months (1st → last day) it is the same number
 *    of whole months just before it; otherwise the same number of days just before it.
 *  - Max length is capped by the validator (24 months).
 * Debt and savings transfers are excluded everywhere (see analyticsRepository).
 */
const AppError = require('../utils/AppError');
const repo = require('../repositories/analyticsRepository');
const reportRepo = require('../repositories/reportRepository');
const { syncDue } = require('./recurringService');
const { addDays, monthOf, monthRange, shiftMonth, toIsoDate } = require('../utils/dates');
const { round2, budgetPercent, budgetStatus } = require('../utils/money');

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY_MS = 86_400_000;
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
/** % change vs a previous value; null when there is nothing to compare with. */
const pctChange = (cur, before) => (before > 0 ? Math.round(((cur - before) / before) * 1000) / 10 : null);
const monthsList = (fromMonth, count) => Array.from({ length: count }, (_, i) => shiftMonth(fromMonth, i));

/** Whole-month ranges compare with the previous whole months; others with the previous N days. */
function previousPeriod(from, to) {
  const lastDayOfToMonth = addDays(monthRange(monthOf(to)).next, -1);
  if (from.endsWith('-01') && to === lastDayOfToMonth) {
    const n = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
    return { from: monthRange(shiftMonth(monthOf(from), -n)).start, to: addDays(from, -1), wholeMonths: n };
  }
  const len = daysBetween(from, to) + 1;
  return { from: addDays(from, -len), to: addDays(from, -1), wholeMonths: null };
}

/** KPI block for one period (daily = filled series of that period). */
function kpis(t, daily, top, today) {
  const elapsed = daily.filter((d) => d.date <= today);
  const income = round2(t.income);
  const expense = round2(t.expense);
  return {
    income,
    expense,
    net: round2(income - expense),
    savingsRate: income > 0 ? Math.round(((income - expense) / income) * 1000) / 10 : null,
    avgDailySpend: elapsed.length ? round2(expense / elapsed.length) : 0,
    count: Number(t.count),
    noSpendDays: elapsed.filter((d) => Number(d.expense) === 0).length,
    daysElapsed: elapsed.length,
    biggestExpense: top ? { ...top, amount: Number(top.amount) } : null,
  };
}

function cumulative(daily, today) {
  let sum = 0;
  return daily.map((d) => {
    sum = round2(sum + Number(d.expense));
    return d.date <= today ? sum : null; // the line stops at today
  });
}

function insights({ cur, prev, change, categories, weekday, budgets }) {
  const out = [];
  // 1) Biggest relevant category move vs the previous period
  const moved = categories
    .filter((c) => c.change !== null && Math.abs(c.change) >= 10 && c.share >= 5)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))[0];
  if (moved) {
    const up = moved.change > 0;
    out.push({ tone: up ? 'bad' : 'good', icon: up ? 'bi-graph-up-arrow' : 'bi-graph-down-arrow', text: `You spent ${Math.abs(moved.change)}% ${up ? 'more' : 'less'} on ${moved.name} than in the previous period.` });
  }
  // 2) Savings rate
  if (cur.income > 0) {
    if (cur.savingsRate >= 20) out.push({ tone: 'good', icon: 'bi-piggy-bank', text: `You saved ${cur.savingsRate}% of your income. Great job!` });
    else if (cur.savingsRate >= 0) out.push({ tone: 'neutral', icon: 'bi-piggy-bank', text: `You saved ${cur.savingsRate}% of your income. Aim for 20% to build a cushion.` });
    else out.push({ tone: 'bad', icon: 'bi-exclamation-triangle', text: `You spent ${Math.abs(cur.savingsRate)}% more than you earned in this period.` });
  }
  // 3) Budget closest to (or over) its limit
  const hot = [...budgets].sort((a, b) => b.percent - a.percent)[0];
  if (hot && hot.percent >= 80) {
    out.push(hot.percent >= 100
      ? { tone: 'bad', icon: 'bi-exclamation-octagon', text: `${hot.name} is ${round2(hot.percent - 100)}% over its budget.` }
      : { tone: 'warning', icon: 'bi-speedometer2', text: `${hot.name} is at ${hot.percent}% of its budget.` });
  } else if (hot) {
    out.push({ tone: 'good', icon: 'bi-check2-circle', text: `All ${budgets.length} budgets are on track (highest: ${hot.name} at ${hot.percent}%).` });
  }
  // 4) Most expensive weekday (average per occurrence, needs a full week of data)
  const busiest = [...weekday].sort((a, b) => b.avg - a.avg)[0];
  if (cur.daysElapsed >= 7 && busiest && busiest.avg > 0) {
    out.push({ tone: 'neutral', icon: 'bi-calendar-week', text: `Your most expensive day is ${busiest.label}.` });
  }
  // 5) Overall spending trend / no-spend days
  if (change.expense !== null && change.expense <= -10) {
    out.push({ tone: 'good', icon: 'bi-arrow-down-circle', text: `Total spending is down ${Math.abs(change.expense)}% compared with the previous period.` });
  } else if (change.expense !== null && change.expense >= 15) {
    out.push({ tone: 'bad', icon: 'bi-arrow-up-circle', text: `Total spending is up ${change.expense}% compared with the previous period.` });
  }
  if (cur.noSpendDays >= 3 && cur.noSpendDays > prev.noSpendDays) {
    out.push({ tone: 'good', icon: 'bi-emoji-sunglasses', text: `You had ${cur.noSpendDays} no-spend days, ${cur.noSpendDays - prev.noSpendDays} more than before.` });
  }
  return out.slice(0, 5);
}

async function overview(userId, { from, to, today }) {
  await syncDue(userId);
  const todayIso = today || toIsoDate(new Date());
  const next = addDays(to, 1);
  const previous = previousPeriod(from, to);
  const prevNext = addDays(previous.to, 1);
  const toMonth = monthOf(to);
  const sparkMonths = monthsList(shiftMonth(toMonth, -5), 6);
  const sparkStart = monthRange(sparkMonths[0]).start;
  const monthAfterTo = monthRange(toMonth).next;
  const trendStart = monthRange(shiftMonth(toMonth, -11)).start;

  const [
    t, pt, daily, prevDaily, expCats, prevExpCats, incCats, prevIncCats, spark, incTrend,
    weekdayRows, weekRows, methods, top, prevTop, notes, budgetRows, rules, recSpent, trend,
  ] = await Promise.all([
    repo.totals(userId, from, next),
    repo.totals(userId, previous.from, prevNext),
    repo.daily(userId, from, next),
    repo.daily(userId, previous.from, prevNext),
    repo.byCategory(userId, from, next, 'expense'),
    repo.byCategory(userId, previous.from, prevNext, 'expense'),
    repo.byCategory(userId, from, next, 'income'),
    repo.byCategory(userId, previous.from, prevNext, 'income'),
    repo.monthlyByCategory(userId, sparkStart, monthAfterTo, 'expense'),
    repo.monthlyByCategory(userId, sparkStart, monthAfterTo, 'income'),
    repo.byWeekday(userId, from, next),
    repo.byWeekOfMonth(userId, from, next),
    repo.byMethod(userId, from, next),
    repo.topExpenses(userId, from, next, 5),
    repo.topExpenses(userId, previous.from, prevNext, 1),
    repo.topNotes(userId, from, next, 5),
    repo.budgetsVsActual(userId, from, next),
    repo.recurringRules(userId),
    repo.recurringSpent(userId, from, next),
    reportRepo.monthlyTrend(userId, trendStart, monthAfterTo),
  ]);

  const cur = kpis(t, daily, top[0], todayIso);
  const prev = kpis(pt, prevDaily, prevTop[0], todayIso);
  const change = {
    income: pctChange(cur.income, prev.income),
    expense: pctChange(cur.expense, prev.expense),
    avgDailySpend: pctChange(cur.avgDailySpend, prev.avgDailySpend),
    count: pctChange(cur.count, prev.count),
    biggestExpense: pctChange(cur.biggestExpense?.amount || 0, prev.biggestExpense?.amount || 0),
    // absolute differences where a % of a % (or of a negative number) would mislead
    net: round2(cur.net - prev.net),
    savingsRate: cur.savingsRate !== null && prev.savingsRate !== null ? round2(cur.savingsRate - prev.savingsRate) : null,
    noSpendDays: cur.noSpendDays - prev.noSpendDays,
  };

  // ---- categories
  const sparkBy = new Map();
  for (const r of spark) {
    if (!sparkBy.has(r.id)) sparkBy.set(r.id, new Map());
    sparkBy.get(r.id).set(r.month, Number(r.total));
  }
  const prevExp = new Map(prevExpCats.map((c) => [c.id, Number(c.total)]));
  const categories = expCats.map((c) => {
    const total = Number(c.total);
    const previousTotal = prevExp.get(c.id) || 0;
    return {
      id: c.id, name: c.name, emoji: c.emoji, color: c.color,
      total, count: Number(c.count),
      share: pct(total, cur.expense),
      avg: round2(total / Number(c.count)),
      previous: previousTotal,
      change: pctChange(total, previousTotal),
      spark: sparkMonths.map((m) => sparkBy.get(c.id)?.get(m) || 0),
    };
  });

  // ---- income sources: top 3 categories + "Other", with a 6-month trend
  const prevInc = new Map(prevIncCats.map((c) => [c.id, Number(c.total)]));
  const incTrendBy = new Map();
  for (const r of incTrend) {
    if (!incTrendBy.has(r.id)) incTrendBy.set(r.id, new Map());
    incTrendBy.get(r.id).set(r.month, Number(r.total));
  }
  const incomeSources = incCats.map((c) => ({
    id: c.id, name: c.name, emoji: c.emoji, color: c.color, total: Number(c.total), count: Number(c.count),
    share: pct(Number(c.total), cur.income), previous: prevInc.get(c.id) || 0, change: pctChange(Number(c.total), prevInc.get(c.id) || 0),
  }));
  // trend series: categories with income in the 6 months (sorted by 6-month total), the rest folded into "Other"
  const incSeriesAll = [...incTrendBy.entries()].map(([id, m]) => ({ id, values: sparkMonths.map((mm) => m.get(mm) || 0) }))
    .map((s) => ({ ...s, sum: s.values.reduce((a, b) => a + b, 0) })).sort((a, b) => b.sum - a.sum);
  const catMeta = new Map([...incCats, ...prevIncCats].map((c) => [c.id, c]));
  const named = incSeriesAll.slice(0, 3);
  const rest = incSeriesAll.slice(3);
  const incomeTrend = {
    months: sparkMonths,
    series: [
      ...named.map((s) => ({ id: s.id, name: catMeta.get(s.id)?.name || 'Income', color: catMeta.get(s.id)?.color || null, emoji: catMeta.get(s.id)?.emoji || '💰', values: s.values })),
      ...(rest.length ? [{ id: null, name: 'Other', color: null, emoji: '➕', values: sparkMonths.map((_, i) => round2(rest.reduce((a, s) => a + s.values[i], 0))) }] : []),
    ],
  };

  // ---- budgets
  const budgets = budgetRows.map((b) => {
    const percent = budgetPercent(b.spent, b.limit);
    return { id: b.id, name: b.name, emoji: b.emoji, color: b.color, limit: Number(b.limit), spent: Number(b.spent), months: Number(b.months), percent, status: budgetStatus(percent) };
  }).sort((a, b) => b.percent - a.percent);

  // ---- patterns
  const weekday = weekdayRows.map((r) => ({ dow: r.dow, label: WEEKDAYS[r.dow - 1], total: Number(r.total), days: Number(r.days), avg: round2(Number(r.total) / Math.max(1, Number(r.days))) }));
  const weekMap = new Map(weekRows.map((r) => [Number(r.week), r]));
  const weekly = [1, 2, 3, 4, 5].map((w) => ({
    week: w,
    label: `Week ${w}`,
    days: w === 5 ? '29–31' : `${(w - 1) * 7 + 1}–${w * 7}`,
    total: Number(weekMap.get(w)?.total || 0),
    count: Number(weekMap.get(w)?.count || 0),
  }));

  // ---- recurring payments (monthly equivalent of active rules)
  const recurring = rules.map((r) => ({ ...r, amount: Number(r.amount), monthly: round2(r.frequency === 'weekly' ? (Number(r.amount) * 52) / 12 : Number(r.amount)) }));
  const recurringMonthly = round2(recurring.filter((r) => r.type === 'expense').reduce((s, r) => s + r.monthly, 0));
  const avgMonthlySpend = cur.daysElapsed ? (cur.expense / cur.daysElapsed) * 30.4375 : 0;

  const result = {
    range: { from, to, days: daily.length },
    previous: { from: previous.from, to: previous.to },
    today: todayIso,
    kpis: cur,
    previousKpis: prev,
    change,
    daily: daily.map((d) => ({ date: d.date, income: Number(d.income), expense: Number(d.expense), count: Number(d.count) })),
    cumulative: { current: cumulative(daily, todayIso), previous: cumulative(prevDaily, '9999-12-31'), previousDates: prevDaily.map((d) => d.date) },
    categories,
    incomeSources,
    incomeTrend,
    budgets,
    patterns: { weekday, weekly },
    methods: methods.map((m) => ({ method: m.method, total: Number(m.total), count: Number(m.count), share: pct(Number(m.total), cur.expense) })),
    recurring: {
      items: recurring,
      monthlyTotal: recurringMonthly,
      shareOfSpending: avgMonthlySpend > 0 ? pct(recurringMonthly, avgMonthlySpend) : null,
      chargedInPeriod: { total: Number(recSpent.total), count: Number(recSpent.count), share: pct(Number(recSpent.total), cur.expense) },
    },
    topExpenses: top.map((x) => ({ ...x, amount: Number(x.amount) })),
    topNotes: notes.map((n) => ({ label: n.label, total: Number(n.total), count: Number(n.count) })),
    trend: trend.map((m) => ({ month: m.month, income: Number(m.income), expense: Number(m.expense), net: round2(Number(m.income) - Number(m.expense)) })),
  };
  result.insights = insights({ cur, prev, change, categories, weekday, budgets });
  return result;
}

/**
 * The client's local "today", trusted only within ±1 day of the server's UTC date
 * (time zones span UTC−12 … UTC+14), so nobody can unlock "future" days by lying.
 */
function effectiveToday(clientToday) {
  const utc = toIsoDate(new Date());
  if (!clientToday) return utc;
  if (clientToday > addDays(utc, 1)) return addDays(utc, 1);
  if (clientToday < addDays(utc, -1)) return addDays(utc, -1);
  return clientToday;
}

/**
 * One day of the Spending calendar.
 *  - totalSpent / count / ranking / categories: expenses only, debt & savings transfers excluded
 *  - expenses are ranked on the server (amount DESC, equal amounts → newer first)
 *  - monthlyDailyAverage: that month's spending ÷ days elapsed in it (up to today)
 *  - systemTransactions: debt / savings moves of the day, listed but never counted
 */
async function dayDetail(userId, { date, today, tz = 'UTC' }) {
  const todayIso = effectiveToday(today);
  if (date > todayIso) {
    throw AppError.badRequest('This day is in the future', [{ field: 'date', issue: 'must not be in the future' }], 'FUTURE_DATE');
  }
  await syncDue(userId);
  const { start, next } = monthRange(monthOf(date));
  const monthEnd = addDays(next, -1);
  const avgEnd = monthEnd < todayIso ? monthEnd : todayIso;
  const elapsed = daysBetween(start, avgEnd) + 1;
  const [expenses, income, system, cats, month] = await Promise.all([
    repo.dayExpenses(userId, date, tz),
    repo.dayIncome(userId, date),
    repo.daySystem(userId, date, tz),
    repo.dayCategories(userId, date),
    repo.totals(userId, start, addDays(avgEnd, 1)),
  ]);
  const totalSpent = round2(expenses.reduce((s, e) => s + Number(e.amount), 0));
  const exactAverage = elapsed > 0 ? Number(month.expense) / elapsed : 0; // % is computed from the unrounded value
  const monthlyDailyAverage = round2(exactAverage);
  return {
    date,
    today: todayIso,
    totalSpent,
    totalIncome: round2(income.total),
    incomeCount: Number(income.count),
    count: expenses.length,
    monthlyDailyAverage,
    diffPercent: exactAverage > 0 ? Math.round(((totalSpent - exactAverage) / exactAverage) * 1000) / 10 : null,
    expenses: expenses.map((e) => ({
      id: e.id,
      title: e.title,
      note: e.note,
      amount: Number(e.amount),
      category: { id: e.categoryId, name: e.categoryName, emoji: e.categoryEmoji, color: e.categoryColor },
      method: e.method,
      isRecurring: e.isRecurring,
      time: e.time,
      rank: Number(e.rank),
      sharePercent: Number(e.sharePercent),
    })),
    categories: cats.map((c) => ({ id: c.id, name: c.name, emoji: c.emoji, color: c.color, amount: Number(c.amount), count: Number(c.count), sharePercent: Number(c.sharePercent) })),
    systemTransactions: system.map((t) => ({
      id: t.id,
      kind: t.debtId ? 'debt' : 'savings',
      type: t.type,
      title: t.title,
      note: t.note,
      amount: Number(t.amount),
      method: t.method,
      time: t.time,
      category: { id: t.categoryId, name: t.categoryName, emoji: t.categoryEmoji, color: t.categoryColor },
      debtId: t.debtId, debtDirection: t.debtDirection, debtPerson: t.debtPerson,
      goalContributionId: t.goalContributionId, goalId: t.goalId, goalContributionType: t.goalContributionType, goalTitle: t.goalTitle,
    })),
  };
}

module.exports = { overview, previousPeriod, dayDetail, effectiveToday };
