const { newUser, categoryId } = require('../helpers');
const { pool } = require('../../src/db/pool');
const { previousPeriod } = require('../../src/services/analyticsService');

afterAll(() => pool.end());
const api = '/api/v1';
const TODAY = '2026-12-15';
const overview = (u, from, to) => u.get(`${api}/reports/overview?from=${from}&to=${to}&today=${TODAY}`);

describe('Reports overview (GET /reports/overview)', () => {
  let u;
  let other;
  let june;
  beforeAll(async () => {
    u = await newUser('ov');
    other = await newUser('ovother');
    const [food, transport, fun, salary] = await Promise.all([
      categoryId(u, 'Food'), categoryId(u, 'Transport'), categoryId(u, 'Fun'), categoryId(u, 'Salary', 'income'),
    ]);
    const add = (body) => u.post(`${api}/transactions`, body);
    // previous period (May)
    await add({ type: 'income', amount: 1000, categoryId: salary, occurredOn: '2026-05-01' });
    await add({ type: 'expense', amount: 100, categoryId: food, occurredOn: '2026-05-10' });
    await add({ type: 'expense', amount: 50, categoryId: transport, occurredOn: '2026-05-11' });
    // current period (June 2026: the 1st is a Monday)
    await add({ type: 'income', amount: 2000, categoryId: salary, occurredOn: '2026-06-01' });
    await add({ type: 'expense', amount: 150, categoryId: food, occurredOn: '2026-06-05', note: 'Korzinka' });
    await add({ type: 'expense', amount: 50, categoryId: food, occurredOn: '2026-06-05', note: ' korzinka ' });
    await add({ type: 'expense', amount: 300, categoryId: transport, occurredOn: '2026-06-12', method: 'cash', note: 'Taxi' });
    await add({ type: 'expense', amount: 20, categoryId: fun, occurredOn: '2026-06-30', method: 'wallet' });
    // system transfers in June (must be excluded from every analytics number)
    expect((await u.post(`${api}/debts`, { personName: 'Ali', direction: 'lent', amount: 500, givenOn: '2026-06-15' })).status).toBe(201);
    const goal = (await u.post(`${api}/goals`, { title: 'Bike', targetAmount: 5000 })).body;
    expect((await u.post(`${api}/goals/${goal.id}/contributions`, { type: 'deposit', amount: 700, occurredOn: '2026-06-16', recordInBalance: true })).status).toBe(201);
    // budget
    expect((await u.put(`${api}/budgets`, { categoryId: food, month: '2026-06', limitAmount: 250 })).status).toBeLessThan(300);
    // another user's data in the same month
    const otherFood = await categoryId(other, 'Food');
    await other.post(`${api}/transactions`, { type: 'expense', amount: 999999, categoryId: otherFood, occurredOn: '2026-06-05', note: 'SECRET' });

    const res = await overview(u, '2026-06-01', '2026-06-30');
    expect(res.status).toBe(200);
    june = res.body;
  });

  test('T94 overview totals and KPIs (transfers excluded)', () => {
    const k = june.kpis;
    expect(k).toMatchObject({ income: 2000, expense: 520, net: 1480, count: 5, savingsRate: 74, noSpendDays: 27, daysElapsed: 30 });
    expect(k.avgDailySpend).toBeCloseTo(17.33, 2);
    expect(k.biggestExpense).toMatchObject({ amount: 300, note: 'Taxi', occurredOn: '2026-06-12', categoryName: 'Transport' });
  });

  test('T95 previous-period comparison (whole month → previous whole month)', () => {
    expect(june.previous).toEqual({ from: '2026-05-01', to: '2026-05-31' });
    expect(june.previousKpis).toMatchObject({ income: 1000, expense: 150, count: 3 });
    expect(june.change.income).toBe(100);
    expect(june.change.expense).toBe(246.7);
    expect(june.change.net).toBe(630);
    expect(june.change.biggestExpense).toBe(200); // 300 vs 100
  });

  test('T96 previous period for custom and multi-month ranges', () => {
    expect(previousPeriod('2026-06-05', '2026-06-14')).toMatchObject({ from: '2026-05-26', to: '2026-06-04' });
    expect(previousPeriod('2026-04-01', '2026-06-30')).toMatchObject({ from: '2026-01-01', to: '2026-03-31', wholeMonths: 3 });
    expect(previousPeriod('2026-01-01', '2026-12-31')).toMatchObject({ from: '2025-01-01', to: '2025-12-31' });
    expect(previousPeriod('2026-03-01', '2026-03-31')).toMatchObject({ from: '2026-02-01', to: '2026-02-28' });
  });

  test('T97 every day is present, empty days are filled with 0; cumulative lines', () => {
    expect(june.daily).toHaveLength(30);
    expect(june.daily[0].date).toBe('2026-06-01');
    expect(june.daily[29].date).toBe('2026-06-30');
    const byDate = Object.fromEntries(june.daily.map((d) => [d.date, d]));
    expect(byDate['2026-06-02']).toEqual({ date: '2026-06-02', income: 0, expense: 0, count: 0 });
    expect(byDate['2026-06-05']).toMatchObject({ expense: 200, count: 2 });
    expect(byDate['2026-06-15'].expense).toBe(0); // debt transfer not counted
    expect(june.cumulative.current).toHaveLength(30);
    expect(june.cumulative.current[29]).toBe(520);
    expect(june.cumulative.previous).toHaveLength(31);
    expect(june.cumulative.previous[30]).toBe(150);
  });

  test('T98 category stats: share, count, average, change, 6-month sparkline', () => {
    const food = june.categories.find((c) => c.name === 'Food');
    const transport = june.categories.find((c) => c.name === 'Transport');
    expect(june.categories.map((c) => c.name)).toEqual(['Transport', 'Food', 'Fun']); // sorted by total
    expect(food).toMatchObject({ total: 200, count: 2, avg: 100, share: 38.5, previous: 100, change: 100 });
    expect(transport).toMatchObject({ total: 300, share: 57.7, change: 500 });
    expect(food.spark).toHaveLength(6);
    expect(food.spark.slice(-2)).toEqual([100, 200]); // May, June
    expect(june.categories.some((c) => /Debt|Savings/.test(c.name))).toBe(false);
  });

  test('T99 budgets vs actual with status colours', () => {
    expect(june.budgets).toEqual([expect.objectContaining({ name: 'Food', limit: 250, spent: 200, percent: 80, status: 'warning' })]);
  });

  test('T100 spending patterns: weekday, week of month, payment methods, notes', () => {
    const fri = june.patterns.weekday.find((d) => d.label === 'Friday');
    expect(june.patterns.weekday).toHaveLength(7);
    expect(fri).toMatchObject({ total: 500, days: 4 });
    expect(june.patterns.weekday.find((d) => d.label === 'Tuesday').total).toBe(20);
    expect(june.patterns.weekly.map((w) => w.total)).toEqual([200, 300, 0, 0, 20]);
    expect(june.methods).toEqual([
      { method: 'cash', total: 300, count: 1, share: 57.7 },
      { method: 'card', total: 200, count: 2, share: 38.5 },
      { method: 'wallet', total: 20, count: 1, share: 3.8 },
    ]);
    expect(june.topNotes[0]).toMatchObject({ total: 300, count: 1 });
    expect(june.topNotes[1]).toMatchObject({ total: 200, count: 2 }); // "Korzinka" + " korzinka " grouped
    expect(june.topExpenses.map((t) => t.amount)).toEqual([300, 150, 50, 20]);
  });

  test('T101 income sources, 12-month trend and rule-based insights', () => {
    expect(june.incomeSources).toEqual([expect.objectContaining({ name: 'Salary', total: 2000, share: 100, change: 100 })]);
    expect(june.incomeTrend.months).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']);
    expect(june.incomeTrend.series[0]).toMatchObject({ name: 'Salary', values: [0, 0, 0, 0, 1000, 2000] });
    expect(june.trend).toHaveLength(12);
    expect(june.trend[11]).toEqual({ month: '2026-06', income: 2000, expense: 520, net: 1480 });
    const texts = june.insights.map((i) => i.text);
    expect(texts.length).toBeGreaterThanOrEqual(3);
    expect(texts.length).toBeLessThanOrEqual(5);
    expect(texts).toEqual(expect.arrayContaining([
      'You spent 500% more on Transport than in the previous period.',
      'You saved 74% of your income. Great job!',
      'Food is at 80% of its budget.',
      'Your most expensive day is Friday.',
    ]));
  });

  test('T102 empty month: zeros, every day filled, no categories, no errors', async () => {
    const res = await overview(u, '2026-02-01', '2026-02-28');
    expect(res.status).toBe(200);
    expect(res.body.kpis).toMatchObject({ income: 0, expense: 0, count: 0, savingsRate: null, avgDailySpend: 0, noSpendDays: 28, biggestExpense: null });
    expect(res.body.daily).toHaveLength(28);
    expect(res.body.daily.every((d) => d.income === 0 && d.expense === 0)).toBe(true);
    expect(res.body.categories).toEqual([]);
    expect(res.body.methods).toEqual([]);
    expect(res.body.change.income).toBeNull();
    expect(Array.isArray(res.body.insights)).toBe(true);
  });

  test('T103 debt and savings transfers are excluded from every section', async () => {
    const res = await overview(u, '2026-06-15', '2026-06-16'); // only the two transfers happened here
    expect(res.status).toBe(200);
    expect(res.body.kpis).toMatchObject({ income: 0, expense: 0, count: 0 });
    expect(res.body.categories).toEqual([]);
    expect(res.body.methods).toEqual([]);
    expect(res.body.topExpenses).toEqual([]);
    // …but they are real transactions (Recent / balance still show them)
    const list = (await u.get(`${api}/transactions?from=2026-06-15&to=2026-06-16`)).body.data;
    expect(list.map((t) => Boolean(t.debtId || t.goalContributionId))).toEqual([true, true]);
  });

  test('T104 invalid ranges return 400', async () => {
    const bad = [
      ['2026-06-30', '2026-06-01'], // from after to
      ['2024-01-01', '2026-06-30'], // longer than 24 months
      ['2026-02-30', '2026-03-10'], // not a real date
      ['2026-06', '2026-06-30'], // wrong format
    ];
    for (const [from, to] of bad) {
      const res = await overview(u, from, to);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect((await u.get(`${api}/reports/overview?from=2026-06-01`)).status).toBe(400); // missing "to"
    expect((await overview(u, '2024-07-01', '2026-06-30')).status).toBe(200); // exactly 24 months is fine
  });

  test('T106 CSV export of a date range contains only that range; half-given range is 400', async () => {
    const res = await u.get(`${api}/reports/export.csv?from=2026-06-05&to=2026-06-12`);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('flowly-2026-06-05_2026-06-12.csv');
    const lines = res.text.trim().split(/\r?\n/).slice(1);
    expect(lines).toHaveLength(3); // 2 × Korzinka + Taxi
    expect(lines.every((l) => /^2026-06-(05|12),/.test(l))).toBe(true);
    expect((await u.get(`${api}/reports/export.csv?from=2026-06-05`)).status).toBe(400);
    expect((await u.get(`${api}/reports/export.csv?month=2026-06`)).status).toBe(200); // old month export still works
  });

  test('T105 another user\'s data is never returned; auth required', async () => {
    expect(june.topNotes.some((n) => n.label === 'SECRET')).toBe(false);
    expect(june.kpis.expense).toBe(520);
    const theirs = (await overview(other, '2026-06-01', '2026-06-30')).body;
    expect(theirs.kpis).toMatchObject({ expense: 999999, count: 1 });
    expect(theirs.budgets).toEqual([]);
    expect(theirs.topNotes.map((n) => n.label)).toEqual(['SECRET']);
    const { request, app } = require('../helpers');
    expect((await request(app).get(`${api}/reports/overview?from=2026-06-01&to=2026-06-30`)).status).toBe(401);
  });
});
