const { newUser, categoryId } = require('../helpers');
const { pool } = require('../../src/db/pool');

afterAll(() => pool.end());
const api = '/api/v1';

describe('Reports daily series (Income vs expenses by day)', () => {
  let u;
  beforeAll(async () => {
    u = await newUser('daily');
    const food = await categoryId(u, 'Food');
    const salary = await categoryId(u, 'Salary', 'income');
    const add = (body) => u.post(`${api}/transactions`, body);
    await add({ type: 'income', amount: 5000, categoryId: salary, occurredOn: '2026-03-01' }); // first day
    await add({ type: 'expense', amount: 120.5, categoryId: food, occurredOn: '2026-03-01' });
    await add({ type: 'expense', amount: 80, categoryId: food, occurredOn: '2026-03-15' });
    await add({ type: 'expense', amount: 20, categoryId: food, occurredOn: '2026-03-15' }); // same day → summed
    await add({ type: 'expense', amount: 999, categoryId: food, occurredOn: '2026-03-31' }); // last day
    await add({ type: 'expense', amount: 1, categoryId: food, occurredOn: '2026-04-01' }); // next month → excluded
    await add({ type: 'expense', amount: 1, categoryId: food, occurredOn: '2026-02-28' }); // previous month → excluded
  });

  test('T51 returns one entry per day, in order, with no gaps (31-day month)', async () => {
    const res = await u.get(`${api}/reports/summary?month=2026-03`);
    expect(res.status).toBe(200);
    const days = res.body.daily.map((d) => d.date);
    expect(days).toHaveLength(31);
    expect(days[0]).toBe('2026-03-01');
    expect(days[30]).toBe('2026-03-31');
    expect(new Set(days).size).toBe(31);
  });

  test('T52 amounts land on the correct day (first, middle, last), same-day rows are summed, other months excluded', async () => {
    const { daily } = (await u.get(`${api}/reports/summary?month=2026-03`)).body;
    const byDate = Object.fromEntries(daily.map((d) => [d.date, d]));
    expect(byDate['2026-03-01']).toEqual({ date: '2026-03-01', income: 5000, expense: 120.5 });
    expect(byDate['2026-03-15']).toEqual({ date: '2026-03-15', income: 0, expense: 100 });
    expect(byDate['2026-03-31']).toEqual({ date: '2026-03-31', income: 0, expense: 999 });
    expect(byDate['2026-03-02']).toEqual({ date: '2026-03-02', income: 0, expense: 0 }); // empty day filled with 0
  });

  test('T53 daily series adds up to the monthly totals', async () => {
    const { daily, totals } = (await u.get(`${api}/reports/summary?month=2026-03`)).body;
    const sum = (k) => Math.round(daily.reduce((s, d) => s + d[k], 0) * 100) / 100;
    expect(sum('income')).toBe(totals.income);
    expect(sum('expense')).toBe(totals.expense);
    expect(totals.expense).toBe(1219.5);
  });

  test('T54 empty month → complete zero series (frontend shows the empty state)', async () => {
    const res = await u.get(`${api}/reports/summary?month=2025-07`);
    expect(res.status).toBe(200);
    expect(res.body.totals.count).toBe(0);
    expect(res.body.daily).toHaveLength(31);
    expect(res.body.daily.every((d) => d.income === 0 && d.expense === 0)).toBe(true);
  });

  test('T55 month lengths: Feb 2027 → 28 days, Feb 2028 (leap) → 29, Apr → 30, Dec → 31 (year rollover)', async () => {
    const len = async (m) => (await u.get(`${api}/reports/summary?month=${m}`)).body.daily.length;
    expect(await len('2027-02')).toBe(28);
    expect(await len('2028-02')).toBe(29);
    expect(await len('2026-04')).toBe(30);
    const dec = (await u.get(`${api}/reports/summary?month=2026-12`)).body.daily;
    expect(dec).toHaveLength(31);
    expect(dec[30].date).toBe('2026-12-31');
  });

  test('T56 series is identical whatever the DB session time zone is', async () => {
    const client = await pool.connect();
    try {
      const run = async (tz) => {
        await client.query(`SET TIME ZONE '${tz}'`); // fixed test constants, not user input
        const { rows } = await client.query(
          `SELECT to_char(d.day, 'YYYY-MM-DD') AS date
           FROM (SELECT ($1::date + n) AS day FROM generate_series(0, ($2::date - $1::date) - 1) AS n) AS d`,
          ['2026-03-01', '2026-04-01'],
        );
        return rows.map((r) => r.date);
      };
      const utc = await run('UTC');
      expect(await run('Pacific/Kiritimati')).toEqual(utc); // UTC+14
      expect(await run('America/Adak')).toEqual(utc); // UTC-10, DST change in March
      expect(utc[0]).toBe('2026-03-01');
      expect(utc).toHaveLength(31);
    } finally {
      await client.query('RESET TIME ZONE');
      client.release();
    }
  });

  test('T57 invalid month → 400; missing month → 400', async () => {
    expect((await u.get(`${api}/reports/summary?month=2026-3`)).status).toBe(400);
    expect((await u.get(`${api}/reports/summary`)).status).toBe(400);
  });
});
