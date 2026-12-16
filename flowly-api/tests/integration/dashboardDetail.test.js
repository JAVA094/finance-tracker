const { newUser, categoryId } = require('../helpers');
const { pool } = require('../../src/db/pool');

afterAll(() => pool.end());
const api = '/api/v1';

describe('Dashboard detail views (Task 1)', () => {
  let u;
  let cat;
  beforeAll(async () => {
    u = await newUser('detail');
    cat = {
      food: await categoryId(u, 'Food'),
      fun: await categoryId(u, 'Fun'),
      coffee: await categoryId(u, 'Coffee'),
    };
    const add = (categoryId, amount, occurredOn, note) => u.post(`${api}/transactions`, { type: 'expense', amount, categoryId, occurredOn, note });
    await u.put(`${api}/budgets`, { categoryId: cat.food, month: '2026-06', limitAmount: 1000 });
    await u.put(`${api}/budgets`, { categoryId: cat.fun, month: '2026-06', limitAmount: 200 });
    await add(cat.food, 300, '2026-06-02', 'Groceries');
    await add(cat.fun, 250, '2026-06-05', 'Concert');
    await add(cat.coffee, 40, '2026-06-07', 'Latte'); // no budget → "unbudgeted"
    await add(cat.food, 100, '2026-05-20', 'May food'); // previous month
  });

  test('T58 budget detail mid-month: totals, avg daily, safe daily limit, forecast, sorted categories', async () => {
    const res = await u.get(`${api}/reports/budget?month=2026-06&today=2026-06-10`);
    expect(res.status).toBe(200);
    const b = res.body;
    expect(b).toMatchObject({ month: '2026-06', limit: 1200, spent: 550, remaining: 650, percent: 45.8, status: 'ok' });
    expect(b.days).toEqual({ total: 30, elapsed: 10, left: 21, isCurrent: true });
    expect(b.avgDaily).toBe(55); // 550 / 10
    expect(b.safeDaily).toBe(30.95); // 650 / 21
    expect(b.forecast).toBe(1650); // 55 × 30
    expect(b.forecastOver).toBe(450);
    expect(b.unbudgetedSpent).toBe(40);
    expect(b.categories.map((c) => [c.categoryName, c.status])).toEqual([['Fun', 'over'], ['Food', 'ok']]);
  });

  test('T59 budget detail for a finished month: no days left, forecast = actual, no safe limit', async () => {
    const b = (await u.get(`${api}/reports/budget?month=2026-06&today=2026-07-03`)).body;
    expect(b.days).toMatchObject({ elapsed: 30, left: 0, isCurrent: false });
    expect(b.safeDaily).toBeNull();
    expect(b.forecast).toBe(550);
  });

  test('T60 budget detail for a month without budgets → zeros (UI shows empty state)', async () => {
    const b = (await u.get(`${api}/reports/budget?month=2025-01&today=2025-01-15`)).body;
    expect(b).toMatchObject({ limit: 0, spent: 0, percent: 0, categories: [] });
  });

  test('T61 summary categories include last month and % change', async () => {
    const s = (await u.get(`${api}/reports/summary?month=2026-06`)).body;
    const food = s.topCategories.find((c) => c.name === 'Food');
    expect(food).toMatchObject({ total: 300, previous: 100, change: 200 });
    const fun = s.topCategories.find((c) => c.name === 'Fun');
    expect(fun).toMatchObject({ previous: 0, change: null });
    expect(s.change.expense).toBe(490); // 590 vs 100
  });

  test('T62 category detail: that month only, totals, change and latest transactions', async () => {
    const res = await u.get(`${api}/reports/category/${cat.food}?month=2026-06`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ month: '2026-06', total: 300, count: 1, previous: 100, change: 200 });
    expect(res.body.category).toMatchObject({ name: 'Food', type: 'expense' });
    expect(res.body.transactions.map((t) => t.note)).toEqual(['Groceries']);
  });

  test('T63 category detail: another user’s category → 404; bad/missing month → 400', async () => {
    const other = await newUser('detail-other');
    expect((await other.get(`${api}/reports/category/${cat.food}?month=2026-06`)).status).toBe(404);
    expect((await u.get(`${api}/reports/category/${cat.food}`)).status).toBe(400);
    expect((await u.get(`${api}/reports/category/abc?month=2026-06`)).status).toBe(400);
  });
});
