const { newUser, categoryId, request, app } = require('../helpers');
const { pool } = require('../../src/db/pool');
const { addDays, toIsoDate } = require('../../src/utils/dates');

afterAll(() => pool.end());
const api = '/api/v1';
const TODAY = '2026-12-16';
const day = (u, date, extra = '') => u.get(`${api}/reports/day?date=${date}&today=${TODAY}${extra}`);
const setCreated = (id, ts) => pool.query('UPDATE transactions SET created_at = $2 WHERE id = $1', [id, ts]);

describe('Spending calendar day detail (GET /reports/day)', () => {
  let u;
  let other;
  let ids;
  beforeAll(async () => {
    u = await newUser('day');
    other = await newUser('dayother');
    const [food, transport, fun, salary] = await Promise.all([
      categoryId(u, 'Food'), categoryId(u, 'Transport'), categoryId(u, 'Fun'), categoryId(u, 'Salary', 'income'),
    ]);
    const add = async (body) => (await u.post(`${api}/transactions`, body)).body.id;
    ids = {
      lunch: await add({ type: 'expense', amount: 100, categoryId: food, occurredOn: '2026-06-10', note: 'Lunch' }),
      taxi: await add({ type: 'expense', amount: 300, categoryId: transport, occurredOn: '2026-06-10', method: 'cash', note: 'Taxi' }),
      cinema: await add({ type: 'expense', amount: 50, categoryId: fun, occurredOn: '2026-06-10', method: 'wallet' }),
      dinner: await add({ type: 'expense', amount: 300, categoryId: food, occurredOn: '2026-06-10', note: 'Dinner' }),
      salary: await add({ type: 'income', amount: 2000, categoryId: salary, occurredOn: '2026-06-10' }),
      late: await add({ type: 'expense', amount: 80, categoryId: food, occurredOn: '2026-06-11', note: 'Late snack' }),
    };
    // Logging times (UTC). Tashkent is UTC+5.
    await setCreated(ids.taxi, '2026-06-10T03:00:00Z'); // 08:00 Tashkent
    await setCreated(ids.dinner, '2026-06-10T10:00:00Z'); // 15:00 Tashkent → newer than Taxi (same amount)
    await setCreated(ids.lunch, '2026-06-10T18:59:00Z'); // 23:59 Tashkent, still 10 June
    await setCreated(ids.late, '2026-06-10T19:30:00Z'); // 00:30 Tashkent on 11 June (still 10 June in UTC)
    // Debt + savings moves on the same day: listed separately, never counted
    expect((await u.post(`${api}/debts`, { personName: 'Ali', direction: 'lent', amount: 500, givenOn: '2026-06-10' })).status).toBe(201);
    const goal = (await u.post(`${api}/goals`, { title: 'Bike', targetAmount: 5000 })).body;
    expect((await u.post(`${api}/goals/${goal.id}/contributions`, { type: 'deposit', amount: 200, occurredOn: '2026-06-10', recordInBalance: true })).status).toBe(201);
    // Someone else's spending on the same day
    const otherFood = await categoryId(other, 'Food');
    await other.post(`${api}/transactions`, { type: 'expense', amount: 999999, categoryId: otherFood, occurredOn: '2026-06-10', note: 'SECRET' });
  });

  test('T107 several expenses: sorted by amount DESC with ranks and shares from the server', async () => {
    const res = await day(u, '2026-06-10', '&tz=Asia/Tashkent');
    expect(res.status).toBe(200);
    const b = res.body;
    expect(b).toMatchObject({ date: '2026-06-10', totalSpent: 750, totalIncome: 2000, count: 4 });
    expect(b.expenses.map((e) => [e.rank, e.title, e.amount, e.sharePercent])).toEqual([
      [1, 'Dinner', 300, 40],
      [2, 'Taxi', 300, 40],
      [3, 'Lunch', 100, 13.3],
      [4, 'Fun', 50, 6.7], // no note → category name is the title
    ]);
    expect(b.expenses[1]).toMatchObject({ method: 'cash', note: 'Taxi', category: { name: 'Transport' } });
    expect(b.categories.map((c) => [c.name, c.amount, c.sharePercent])).toEqual([['Food', 400, 53.3], ['Transport', 300, 40], ['Fun', 50, 6.7]]);
  });

  test('T108 equal amounts keep a stable order: newer first (Dinner logged after Taxi)', async () => {
    const a = (await day(u, '2026-06-10')).body.expenses.map((e) => e.id);
    const b = (await day(u, '2026-06-10')).body.expenses.map((e) => e.id);
    expect(a).toEqual(b);
    expect(a.slice(0, 2)).toEqual([ids.dinner, ids.taxi]);
  });

  test('T109 comparison with the average daily spend of that month', async () => {
    const b = (await day(u, '2026-06-10')).body;
    // June (30 days, all in the past): 750 + 80 = 830 → 27.67 per day
    expect(b.monthlyDailyAverage).toBeCloseTo(27.67, 2);
    expect(b.diffPercent).toBe(2610.8); // (750 − 27.667) ÷ 27.667
  });

  test('T110 day with one expense → rank 1, 100 %', async () => {
    const b = (await day(u, '2026-06-11', '&tz=Asia/Tashkent')).body;
    expect(b).toMatchObject({ totalSpent: 80, count: 1, totalIncome: 0 });
    expect(b.expenses).toEqual([expect.objectContaining({ rank: 1, sharePercent: 100, title: 'Late snack' })]);
    expect(b.categories).toEqual([expect.objectContaining({ name: 'Food', amount: 80, sharePercent: 100 })]);
  });

  test('T111 day with no data → zeros and empty lists (not an error)', async () => {
    const res = await day(u, '2026-06-12');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ totalSpent: 0, totalIncome: 0, count: 0, expenses: [], categories: [], systemTransactions: [] });
    expect(res.body.diffPercent).toBe(-100);
  });

  test('T112 future dates are rejected with 400 (a fake "today" cannot unlock them)', async () => {
    const utc = toIsoDate(new Date());
    const tomorrowPlus = addDays(utc, 2);
    const res = await u.get(`${api}/reports/day?date=${tomorrowPlus}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('FUTURE_DATE');
    const fake = await u.get(`${api}/reports/day?date=${addDays(utc, 30)}&today=${addDays(utc, 40)}`);
    expect(fake.status).toBe(400);
    // the client's "today" (time zone ahead of UTC) is accepted within ±1 day
    expect((await u.get(`${api}/reports/day?date=${addDays(utc, 1)}&today=${addDays(utc, 1)}`)).status).toBe(200);
  });

  test('T113 invalid date / time zone → 400 VALIDATION_ERROR', async () => {
    for (const q of ['date=2026-02-30', 'date=2026-6-1', 'date=today', '', 'date=2026-06-10&tz=Mars/Base', "date=2026-06-10&tz=UTC';DROP"]) {
      const res = await u.get(`${api}/reports/day?${q}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  test('T114 debt and savings moves are excluded from total and ranking, listed separately', async () => {
    const b = (await day(u, '2026-06-10')).body;
    expect(b.totalSpent).toBe(750);
    expect(b.expenses.some((e) => e.amount === 500 || e.amount === 200)).toBe(false);
    expect(b.categories.some((c) => /Debt|Savings/.test(c.name))).toBe(false);
    expect(b.systemTransactions.map((t) => [t.kind, t.type, t.amount])).toEqual([['debt', 'expense', 500], ['savings', 'expense', 200]]);
    expect(b.systemTransactions[1]).toMatchObject({ goalTitle: 'Bike', goalContributionType: 'deposit' });
    expect(b.systemTransactions[0]).toMatchObject({ debtDirection: 'lent', debtPerson: 'Ali' });
  });

  test('T115 another user\'s transactions are never returned; auth required', async () => {
    const b = (await day(u, '2026-06-10')).body;
    expect(b.expenses.some((e) => e.title === 'SECRET' || e.amount === 999999)).toBe(false);
    const theirs = (await day(other, '2026-06-10')).body;
    expect(theirs.expenses.map((e) => e.title)).toEqual(['SECRET']);
    expect(theirs.systemTransactions).toEqual([]);
    expect((await request(app).get(`${api}/reports/day?date=2026-06-10`)).status).toBe(401);
  });

  test('T116 time zone boundary: entries near midnight stay on the user\'s calendar day', async () => {
    // "Late snack" was logged at 00:30 on 11 June in Tashkent (= 19:30 UTC on 10 June)
    const d10 = (await day(u, '2026-06-10', '&tz=Asia/Tashkent')).body;
    const d11 = (await day(u, '2026-06-11', '&tz=Asia/Tashkent')).body;
    expect(d10.expenses.some((e) => e.title === 'Late snack')).toBe(false);
    expect(d11.expenses[0]).toMatchObject({ title: 'Late snack', time: '00:30' });
    // "Lunch" logged at 23:59 Tashkent on 10 June stays on 10 June with that time
    expect(d10.expenses.find((e) => e.title === 'Lunch').time).toBe('23:59');
    expect(d10.expenses.find((e) => e.title === 'Taxi').time).toBe('08:00');
    // In UTC the snack was logged the day before its date → no misleading clock time
    const d11utc = (await day(u, '2026-06-11', '&tz=UTC')).body;
    expect(d11utc.expenses[0].time).toBeNull();
    // entries back-dated much later (created in December) have no time either
    expect(d10.expenses.find((e) => e.title === 'Fun').time).toBeNull();
  });
});
