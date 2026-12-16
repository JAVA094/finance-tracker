const { newUser, categoryId } = require('../helpers');
const { pool } = require('../../src/db/pool');

afterAll(() => pool.end());
const api = '/api/v1';

const balance = async (u) => (await u.get(`${api}/reports/dashboard?month=2026-06&today=2026-06-20`)).body.balance;
const newGoal = async (u, extra = {}) => (await u.post(`${api}/goals`, { title: 'Laptop 💻', targetAmount: 1000000, ...extra })).body;
const contribute = (u, goalId, type, amount, extra = {}) =>
  u.post(`${api}/goals/${goalId}/contributions`, { type, amount, occurredOn: '2026-06-10', ...extra });
const savingsTxs = async (u) => (await u.get(`${api}/transactions?limit=100`)).body.data.filter((t) => t.goalContributionId);
const dbSaved = async (goalId) => {
  const { rows } = await pool.query(
    `SELECT g.saved_amount::float AS saved,
            COALESCE((SELECT SUM(CASE WHEN type = 'deposit' THEN amount ELSE -amount END) FROM goal_contributions c WHERE c.goal_id = g.id), 0)::float AS derived
     FROM goals g WHERE g.id = $1`,
    [goalId],
  );
  return rows[0];
};

describe('Goal contributions', () => {
  test('T80 deposit (balance checkbox OFF by default) → saved up, history entry, NO transaction, balance unchanged', async () => {
    const u = await newUser('goal');
    const g = await newGoal(u);
    const res = await contribute(u, g.id, 'deposit', 250000, { note: 'Stipend' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ savedAmount: 250000, percent: 25, remaining: 750000, reached: false, justReached: false });
    const hist = (await u.get(`${api}/goals/${g.id}/contributions`)).body.data;
    expect(hist).toEqual([expect.objectContaining({ type: 'deposit', amount: 250000, note: 'Stipend', occurredOn: '2026-06-10', inBalance: false })]);
    expect(await savingsTxs(u)).toHaveLength(0);
    expect(await balance(u)).toBe(0);
  });

  test('T81 deposit with "record in my balance" ON → EXPENSE tx in system "Savings" category, balance down', async () => {
    const u = await newUser('goal');
    const g = await newGoal(u);
    await contribute(u, g.id, 'deposit', 100000, { recordInBalance: true });
    const [tx] = await savingsTxs(u);
    expect(tx).toMatchObject({ type: 'expense', amount: 100000, categoryName: 'Savings', goalId: g.id, goalContributionType: 'deposit', goalTitle: 'Laptop 💻' });
    expect(await balance(u)).toBe(-100000);
  });

  test('T82 withdraw → saved down; with balance ON → INCOME tx, balance up', async () => {
    const u = await newUser('goal');
    const g = await newGoal(u);
    await contribute(u, g.id, 'deposit', 300000, { recordInBalance: true });
    const res = await contribute(u, g.id, 'withdraw', 120000, { recordInBalance: true, note: 'Emergency' });
    expect(res.status).toBe(201);
    expect(res.body.savedAmount).toBe(180000);
    expect((await savingsTxs(u)).map((t) => t.type).sort()).toEqual(['expense', 'income']);
    expect(await balance(u)).toBe(-180000);
    const hist = (await u.get(`${api}/goals/${g.id}/contributions`)).body.data;
    expect(hist.map((h) => h.type)).toEqual(['withdraw', 'deposit']); // newest first (same day → by id)
  });

  test('T83 over-withdraw → 400 INSUFFICIENT_SAVED with a clear message; nothing changes', async () => {
    const u = await newUser('goal');
    const g = await newGoal(u);
    await contribute(u, g.id, 'deposit', 50000);
    const res = await contribute(u, g.id, 'withdraw', '50000.01');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INSUFFICIENT_SAVED');
    expect(res.body.error.message).toMatch(/at most 50000/);
    expect((await dbSaved(g.id)).saved).toBe(50000);
    expect((await u.get(`${api}/goals/${g.id}/contributions`)).body.data).toHaveLength(1);
  });

  test('T84 deposit over target is allowed → reached, percent capped at 100, overTarget reported, justReached once', async () => {
    const u = await newUser('goal');
    const g = await newGoal(u, { targetAmount: 100000 });
    const first = await contribute(u, g.id, 'deposit', 130000);
    expect(first.body).toMatchObject({ savedAmount: 130000, percent: 100, reached: true, remaining: 0, overTarget: 30000, justReached: true });
    const second = await contribute(u, g.id, 'deposit', 1000);
    expect(second.body.justReached).toBe(false); // confetti only the first time
  });

  test('T85 a completed goal becomes active again when a withdrawal takes it below target', async () => {
    const u = await newUser('goal');
    const g = await newGoal(u, { targetAmount: 100000 });
    await contribute(u, g.id, 'deposit', 100000);
    const res = await contribute(u, g.id, 'withdraw', 1);
    expect(res.body).toMatchObject({ savedAmount: 99999, reached: false, reopened: true, remaining: 1 });
    expect(res.body.percent).toBeLessThan(100);
    // and back to 100 % with a deposit
    expect((await contribute(u, g.id, 'deposit', 1)).body).toMatchObject({ reached: true, justReached: true });
  });

  test('T86 another user’s goal → 404 everywhere (list/add/delete contribution, get, edit, delete)', async () => {
    const owner = await newUser('goal-owner');
    const other = await newUser('goal-other');
    const g = await newGoal(owner);
    const c = (await contribute(owner, g.id, 'deposit', 1000)).body;
    expect((await other.get(`${api}/goals/${g.id}`)).status).toBe(404);
    expect((await other.get(`${api}/goals/${g.id}/contributions`)).status).toBe(404);
    expect((await contribute(other, g.id, 'deposit', 1)).status).toBe(404);
    expect((await contribute(other, g.id, 'withdraw', 1)).status).toBe(404);
    expect((await other.del(`${api}/goals/${g.id}/contributions/${c.contributionId}`)).status).toBe(404);
    expect((await other.put(`${api}/goals/${g.id}`, { title: 'x', targetAmount: 1 })).status).toBe(404);
    expect((await other.del(`${api}/goals/${g.id}`)).status).toBe(404);
    expect((await dbSaved(g.id)).saved).toBe(1000);
  });

  test('T87 deleting a contribution recalculates saved_amount and removes its transaction; reopens a completed goal', async () => {
    const u = await newUser('goal');
    const g = await newGoal(u, { targetAmount: 100000 });
    await contribute(u, g.id, 'deposit', 60000, { recordInBalance: true });
    const second = (await contribute(u, g.id, 'deposit', 40000, { recordInBalance: true })).body;
    expect(second.reached).toBe(true);
    const res = await u.del(`${api}/goals/${g.id}/contributions/${second.contributionId}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ savedAmount: 60000, reached: false, reopened: true });
    expect(await dbSaved(g.id)).toEqual({ saved: 60000, derived: 60000 });
    expect(await savingsTxs(u)).toHaveLength(1);
    expect(await balance(u)).toBe(-60000);
  });

  test('T88 a deposit that was already withdrawn cannot be deleted (400); delete the withdrawal first', async () => {
    const u = await newUser('goal');
    const g = await newGoal(u);
    const dep = (await contribute(u, g.id, 'deposit', 50000)).body;
    const wd = (await contribute(u, g.id, 'withdraw', 30000)).body;
    const blocked = await u.del(`${api}/goals/${g.id}/contributions/${dep.contributionId}`);
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.code).toBe('CONTRIBUTION_IN_USE');
    expect((await u.del(`${api}/goals/${g.id}/contributions/${wd.contributionId}`)).status).toBe(200);
    expect((await u.del(`${api}/goals/${g.id}/contributions/${dep.contributionId}`)).body.savedAmount).toBe(0);
    expect(await dbSaved(g.id)).toEqual({ saved: 0, derived: 0 });
  });

  test('T89 savings transactions are excluded from totals, spending by category, daily series and budgets', async () => {
    const u = await newUser('goal-analytics');
    const food = await categoryId(u, 'Food');
    await u.post(`${api}/transactions`, { type: 'expense', amount: 1000, categoryId: food, occurredOn: '2026-06-10' });
    await u.put(`${api}/budgets`, { categoryId: food, month: '2026-06', limitAmount: 2000 });
    const g = await newGoal(u);
    await contribute(u, g.id, 'deposit', 500000, { recordInBalance: true });
    await contribute(u, g.id, 'withdraw', 200000, { recordInBalance: true });

    const s = (await u.get(`${api}/reports/summary?month=2026-06`)).body;
    expect(s.totals).toMatchObject({ income: 0, expense: 1000, count: 1 });
    expect(s.topCategories.map((c) => c.name)).toEqual(['Food']);
    expect(s.incomeCategories).toEqual([]);
    expect(s.daily.find((d) => d.date === '2026-06-10')).toMatchObject({ income: 0, expense: 1000 });
    const dash = (await u.get(`${api}/reports/dashboard?month=2026-06&today=2026-06-20`)).body;
    expect(dash.byCategory.map((c) => c.name)).toEqual(['Food']);
    expect(dash.balance).toBe(-1000 - 500000 + 200000); // balance still includes the money moves
    expect((await u.get(`${api}/budgets?month=2026-06`)).body.data[0]).toMatchObject({ spent: 1000 });
  });

  test('T90 savings-linked transactions are protected; "Savings" category is system-only', async () => {
    const u = await newUser('goal-protect');
    const g = await newGoal(u);
    await contribute(u, g.id, 'deposit', 1000, { recordInBalance: true });
    const [tx] = await savingsTxs(u);
    expect((await u.del(`${api}/transactions/${tx.id}`)).status).toBe(409);
    const cats = (await u.get(`${api}/categories`)).body.data.filter((c) => c.name === 'Savings');
    expect(cats.every((c) => c.isSystem)).toBe(true);
    const manual = await u.post(`${api}/transactions`, { type: 'expense', amount: 5, categoryId: cats.find((c) => c.type === 'expense').id, occurredOn: '2026-06-01' });
    expect(manual.status).toBe(400);
    expect(manual.body.error.code).toBe('SYSTEM_CATEGORY');
  });

  test('T91 GET /goals returns saved, target, percent, remaining, deadline; deleting a goal removes contributions and their transactions', async () => {
    const u = await newUser('goal');
    const g = await newGoal(u, { deadline: '2027-01-31' });
    await contribute(u, g.id, 'deposit', 400000, { recordInBalance: true });
    const list = (await u.get(`${api}/goals`)).body.data;
    expect(list[0]).toMatchObject({ savedAmount: 400000, targetAmount: 1000000, percent: 40, remaining: 600000, deadline: '2027-01-31', overTarget: 0 });
    expect((await u.del(`${api}/goals/${g.id}`)).status).toBe(204);
    expect(await savingsTxs(u)).toHaveLength(0);
    expect(await balance(u)).toBe(0);
    const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM goal_contributions WHERE goal_id = $1', [g.id]);
    expect(rows[0].n).toBe(0);
  });

  test.each([
    ['T92a zero amount', { amount: 0 }],
    ['T92b three decimals', { amount: 1.234 }],
    ['T92c invalid type', { type: 'transfer' }],
    ['T92d date far in the future', { occurredOn: '2099-01-01' }],
    ['T92e non-boolean recordInBalance', { recordInBalance: 'yes' }],
  ])('%s → 400 VALIDATION_ERROR', async (_n, patch) => {
    const u = await newUser('goal-val');
    const g = await newGoal(u);
    const res = await u.post(`${api}/goals/${g.id}/contributions`, { type: 'deposit', amount: 10, ...patch });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('T93 legacy PATCH /contribute is recorded in the history and keeps saved_amount consistent', async () => {
    const u = await newUser('goal');
    const g = await newGoal(u);
    await u.patch(`${api}/goals/${g.id}/contribute`, { amount: 700 });
    await u.patch(`${api}/goals/${g.id}/contribute`, { amount: 200, action: 'withdraw' });
    expect((await u.get(`${api}/goals/${g.id}/contributions`)).body.data).toHaveLength(2);
    expect(await dbSaved(g.id)).toEqual({ saved: 500, derived: 500 });
  });
});
