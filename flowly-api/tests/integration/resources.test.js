const { app, request, newUser, categoryId, today } = require('../helpers');
const { pool } = require('../../src/db/pool');

afterAll(() => pool.end());
const api = '/api/v1';
const tx = (catId, extra = {}) => ({ type: 'expense', amount: 45000, categoryId: catId, method: 'card', note: 'Lunch', occurredOn: '2026-12-10', ...extra });

describe('Transactions CRUD + validation', () => {
  let u;
  let food;
  beforeAll(async () => {
    u = await newUser('tx');
    food = await categoryId(u, 'Food');
  });

  test('T19 create → 201 with Location header and exact amount', async () => {
    const res = await u.post(`${api}/transactions`, tx(food, { amount: '45000.50' }));
    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/api/v1/transactions/${res.body.id}`);
    expect(res.body).toMatchObject({ amount: 45000.5, categoryName: 'Food', note: 'Lunch', occurredOn: '2026-12-10' });
  });

  test.each([
    ['T20 negative amount', { amount: -5 }, 'amount'],
    ['T21 three decimal places', { amount: 10.123 }, 'amount'],
    ['T22 zero amount', { amount: 0 }, 'amount'],
    ['T23 note longer than 200 chars', { note: 'x'.repeat(201) }, 'note'],
    ['T24 impossible date 2026-02-30', { occurredOn: '2026-02-30' }, 'occurredOn'],
    ['T25 date more than a year ahead', { occurredOn: '2099-01-01' }, 'occurredOn'],
    ['T26 invalid payment method', { method: 'bitcoin' }, 'method'],
    ['T27 invalid type', { type: 'refund' }, 'type'],
  ])('%s → 400 VALIDATION_ERROR', async (_name, patch, field) => {
    const res = await u.post(`${api}/transactions`, tx(food, patch));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });

  test('T28 expense with an income category → 400 CATEGORY_TYPE_MISMATCH', async () => {
    const salary = await categoryId(u, 'Salary', 'income');
    const res = await u.post(`${api}/transactions`, tx(salary));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CATEGORY_TYPE_MISMATCH');
  });

  test('T29 list: pagination, type filter, search, date range, sort', async () => {
    for (let i = 1; i <= 5; i++) {
      await u.post(`${api}/transactions`, tx(food, { amount: i * 1000, note: `Coffee ${i}`, occurredOn: `2026-11-0${i}` }));
    }
    const page = await u.get(`${api}/transactions?limit=2&page=2&q=coffee&sort=amount_desc`);
    expect(page.status).toBe(200);
    expect(page.body).toMatchObject({ page: 2, limit: 2, total: 5, totalPages: 3 });
    expect(page.body.data.map((t) => t.amount)).toEqual([3000, 2000]);
    expect((await u.get(`${api}/transactions?type=income`)).body.total).toBe(0);
    expect((await u.get(`${api}/transactions?from=2026-11-02&to=2026-11-03`)).body.total).toBe(2);
  });

  test('T30 limit is capped at 100 and sort must be on the allow-list', async () => {
    expect((await u.get(`${api}/transactions?limit=1000`)).status).toBe(400);
    expect((await u.get(`${api}/transactions?sort=${encodeURIComponent('amount;DROP TABLE users')}`)).status).toBe(400);
  });

  test('T31 read one, update (PUT), delete → then 404', async () => {
    const created = (await u.post(`${api}/transactions`, tx(food))).body;
    expect((await u.get(`${api}/transactions/${created.id}`)).body.id).toBe(created.id);
    const upd = await u.put(`${api}/transactions/${created.id}`, tx(food, { amount: 99.99, note: 'Dinner' }));
    expect(upd.status).toBe(200);
    expect(upd.body).toMatchObject({ amount: 99.99, note: 'Dinner' });
    expect((await u.del(`${api}/transactions/${created.id}`)).status).toBe(204);
    expect((await u.get(`${api}/transactions/${created.id}`)).status).toBe(404);
  });

  test('T32 receipt: real PNG upload 204 + download; script disguised as .png rejected 400', async () => {
    const created = (await u.post(`${api}/transactions`, tx(food))).body;
    const png = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a0f50000000049454e44ae426082',
      'hex',
    );
    const up = await request(app)
      .put(`${api}/transactions/${created.id}/receipt`)
      .set('Authorization', `Bearer ${u.token}`)
      .attach('receipt', png, { filename: 'r.png', contentType: 'image/png' });
    expect(up.status).toBe(204);
    const down = await u.get(`${api}/transactions/${created.id}/receipt`);
    expect(down.status).toBe(200);
    expect(down.headers['content-type']).toBe('image/png');
    const fake = await request(app)
      .put(`${api}/transactions/${created.id}/receipt`)
      .set('Authorization', `Bearer ${u.token}`)
      .attach('receipt', Buffer.from('<script>alert(1)</script>'), { filename: 'x.png', contentType: 'image/png' });
    expect(fake.status).toBe(400);
    expect(fake.body.error.code).toBe('UNSUPPORTED_FILE');
  });
});

describe('Categories, budgets, goals', () => {
  let u;
  beforeAll(async () => {
    u = await newUser('res');
  });

  test('T33 categories: create 201, duplicate 409, bad colour 400, update 200, delete in-use 409, delete unused 204', async () => {
    const c = await u.post(`${api}/categories`, { name: 'Gym', emoji: '🏋️', color: '#7C5CFF', type: 'expense' });
    expect(c.status).toBe(201);
    expect((await u.post(`${api}/categories`, { name: 'Gym', emoji: '🏋️', color: '#7C5CFF', type: 'expense' })).status).toBe(409);
    expect((await u.post(`${api}/categories`, { name: 'Bad', emoji: 'x', color: 'red', type: 'expense' })).status).toBe(400);
    const upd = await u.put(`${api}/categories/${c.body.id}`, { name: 'Gym & Sport', emoji: '⚽', color: '#3DFFA2' });
    expect(upd.body.name).toBe('Gym & Sport');
    await u.post(`${api}/transactions`, tx(c.body.id));
    const inUse = await u.del(`${api}/categories/${c.body.id}`);
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.code).toBe('CATEGORY_IN_USE');
    const unused = await u.post(`${api}/categories`, { name: 'Temp', emoji: '🧪', color: '#FFB020', type: 'income' });
    expect((await u.del(`${api}/categories/${unused.body.id}`)).status).toBe(204);
  });

  test('T34 budget upsert: 201 then 200; spent / percent / warning status computed', async () => {
    const food = await categoryId(u, 'Food');
    const month = today().slice(0, 7);
    const created = await u.put(`${api}/budgets`, { categoryId: food, month, limitAmount: 100000 });
    expect(created.status).toBe(201);
    await u.post(`${api}/transactions`, tx(food, { amount: 85000, occurredOn: `${month}-01` }));
    const updated = await u.put(`${api}/budgets`, { categoryId: food, month, limitAmount: 100000 });
    expect(updated.status).toBe(200);
    const list = await u.get(`${api}/budgets?month=${month}`);
    expect(list.body.data[0]).toMatchObject({ spent: 85000, percent: 85, status: 'warning', remaining: 15000 });
  });

  test('T35 budget validation: bad month 400, income category 400', async () => {
    expect((await u.get(`${api}/budgets?month=2026-13`)).status).toBe(400);
    const salary = await categoryId(u, 'Salary', 'income');
    expect((await u.put(`${api}/budgets`, { categoryId: salary, month: '2026-12', limitAmount: 5 })).status).toBe(400);
  });

  test('T36 goals: create, contribute to 100% (justReached), over-withdraw 400, delete', async () => {
    const g = await u.post(`${api}/goals`, { title: 'Laptop', targetAmount: 1000, deadline: '2027-06-01' });
    expect(g.status).toBe(201);
    const half = await u.patch(`${api}/goals/${g.body.id}/contribute`, { amount: 500 });
    expect(half.body).toMatchObject({ savedAmount: 500, percent: 50, justReached: false });
    const done = await u.patch(`${api}/goals/${g.body.id}/contribute`, { amount: 500 });
    expect(done.body).toMatchObject({ savedAmount: 1000, reached: true, justReached: true });
    const over = await u.patch(`${api}/goals/${g.body.id}/contribute`, { amount: 5000, action: 'withdraw' });
    expect(over.status).toBe(400);
    expect(over.body.error.code).toBe('INSUFFICIENT_SAVED');
    expect((await u.del(`${api}/goals/${g.body.id}`)).status).toBe(204);
  });
});

describe('Reports + recurring', () => {
  test('T37 summary totals, daily series and CSV export (formula injection neutralised)', async () => {
    const u = await newUser('rep');
    const food = await categoryId(u, 'Food');
    const salary = await categoryId(u, 'Salary', 'income');
    await u.post(`${api}/transactions`, { type: 'income', amount: 1000, categoryId: salary, occurredOn: '2026-10-01' });
    await u.post(`${api}/transactions`, tx(food, { amount: 250, occurredOn: '2026-10-02', note: '=cmd|calc' }));
    const s = await u.get(`${api}/reports/summary?month=2026-10`);
    expect(s.body.totals).toMatchObject({ income: 1000, expense: 250, net: 750, count: 2, savingsRate: 75 });
    expect(s.body.daily).toHaveLength(31);
    expect(s.body.topCategories[0]).toMatchObject({ name: 'Food', total: 250, share: 100 });
    const csv = await u.get(`${api}/reports/export.csv?month=2026-10`);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.headers['content-disposition']).toMatch(/flowly-2026-10\.csv/);
    expect(csv.text).toContain("'=cmd|calc");
  });

  test('T38 recurring rule back-fills past occurrences exactly once (idempotent)', async () => {
    const u = await newUser('rec');
    const bills = await categoryId(u, 'Bills');
    const start = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);
    const r = await u.post(`${api}/recurring`, { type: 'expense', amount: 10, categoryId: bills, frequency: 'weekly', startDate: start, note: 'Gym' });
    expect(r.status).toBe(201);
    expect(r.body.runsCount).toBe(3); // day 0, 7, 14
    await Promise.all([u.get(`${api}/transactions`), u.get(`${api}/transactions`), u.get(`${api}/reports/dashboard`)]);
    const list = await u.get(`${api}/transactions?q=Gym`);
    expect(list.body.total).toBe(3);
    expect(list.body.data[0].isRecurring).toBe(true);
  });

  test('T39 dashboard returns balance, streak and 6-month trend', async () => {
    const u = await newUser('dash');
    const food = await categoryId(u, 'Food');
    await u.post(`${api}/transactions`, tx(food, { amount: 100, occurredOn: today() }));
    const d = await u.get(`${api}/reports/dashboard?today=${today()}`);
    expect(d.status).toBe(200);
    expect(d.body.balance).toBe(-100);
    expect(d.body.streak).toEqual({ days: 1, loggedToday: true });
    expect(d.body.trend).toHaveLength(6);
  });
});
