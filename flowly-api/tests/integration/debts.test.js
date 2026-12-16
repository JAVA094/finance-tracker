const { app, request, newUser, categoryId } = require('../helpers');
const { pool } = require('../../src/db/pool');

afterAll(() => pool.end());
const api = '/api/v1';

const balance = async (u) => (await u.get(`${api}/reports/dashboard?month=2026-06&today=2026-06-20`)).body.balance;
const lend = (u, extra = {}) =>
  u.post(`${api}/debts`, { personName: 'Friend A', direction: 'lent', amount: 300000, givenOn: '2026-06-01', dueDate: '2026-06-30', note: 'Laptop repair', ...extra });
const borrow = (u, extra = {}) =>
  u.post(`${api}/debts`, { personName: 'Friend B', direction: 'borrowed', amount: 400000, givenOn: '2026-06-02', ...extra });
const pay = (u, id, amount, extra = {}) => u.post(`${api}/debts/${id}/payments`, { amount, paidOn: '2026-06-10', ...extra });
const debtTxs = async (u) => (await u.get(`${api}/transactions?limit=100`)).body.data.filter((t) => t.debtId);

describe('Debts — CRUD and balance effect', () => {
  test('T64 lend 300 000 → 201, open, EXPENSE "Debt / Loan" transaction with Debt badge, balance −300 000', async () => {
    const u = await newUser('debt');
    const res = await lend(u);
    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/api/v1/debts/${res.body.id}`);
    expect(res.body).toMatchObject({ personName: 'Friend A', direction: 'lent', amount: 300000, paidAmount: 0, remaining: 300000, status: 'open', payments: [] });
    expect(await balance(u)).toBe(-300000);
    const [tx] = await debtTxs(u);
    expect(tx).toMatchObject({ type: 'expense', amount: 300000, categoryName: 'Debt / Loan', debtId: res.body.id, debtDirection: 'lent', debtPerson: 'Friend A' });
  });

  test('T65 borrow 400 000 → INCOME transaction, balance +400 000 (lent 300k + borrowed 400k = +100k)', async () => {
    const u = await newUser('debt');
    await lend(u);
    const res = await borrow(u);
    expect(res.status).toBe(201);
    expect(await balance(u)).toBe(100000);
    expect((await debtTxs(u)).map((t) => t.type).sort()).toEqual(['expense', 'income']);
  });

  test('T66 "Also record in my balance" OFF → debt saved, no transaction, balance unchanged', async () => {
    const u = await newUser('debt');
    const res = await lend(u, { recordInBalance: false });
    expect(res.status).toBe(201);
    expect(res.body.recordInBalance).toBe(false);
    expect(await debtTxs(u)).toHaveLength(0);
    expect(await balance(u)).toBe(0);
  });

  test('T67 partial payment on a lent debt → INCOME tx, paid/remaining updated, still open', async () => {
    const u = await newUser('debt');
    const d = (await lend(u)).body;
    const res = await pay(u, d.id, 100000, { note: 'first part' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ paidAmount: 100000, remaining: 200000, status: 'open' });
    expect(res.body.payments).toHaveLength(1);
    expect(res.body.payments[0]).toMatchObject({ amount: 100000, paidOn: '2026-06-10', inBalance: true });
    expect(await balance(u)).toBe(-200000); // −300k + 100k
    const paymentTx = (await debtTxs(u)).find((t) => t.type === 'income');
    expect(paymentTx).toMatchObject({ amount: 100000, categoryName: 'Debt / Loan' });
  });

  test('T68 full payment → auto-settled; any further payment → 400 DEBT_SETTLED', async () => {
    const u = await newUser('debt');
    const d = (await lend(u)).body;
    await pay(u, d.id, 100000);
    const full = await pay(u, d.id, '200000.00');
    expect(full.body).toMatchObject({ paidAmount: 300000, remaining: 0, status: 'settled' });
    expect(await balance(u)).toBe(0);
    const again = await pay(u, d.id, 1);
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('DEBT_SETTLED');
  });

  test('T69 overpayment → 400 OVERPAYMENT and nothing changes', async () => {
    const u = await newUser('debt');
    const d = (await lend(u)).body;
    await pay(u, d.id, 250000);
    const over = await pay(u, d.id, '50000.01');
    expect(over.status).toBe(400);
    expect(over.body.error.code).toBe('OVERPAYMENT');
    const after = (await u.get(`${api}/debts/${d.id}`)).body;
    expect(after).toMatchObject({ paidAmount: 250000, status: 'open' });
    expect(after.payments).toHaveLength(1);
    expect(await debtTxs(u)).toHaveLength(2); // principal + 1 payment, no extra tx
  });

  test('T70 deleting a payment → paid recalculated, status back to open, its transaction removed', async () => {
    const u = await newUser('debt');
    const d = (await lend(u)).body;
    await pay(u, d.id, 100000);
    const settled = (await pay(u, d.id, 200000)).body;
    expect(settled.status).toBe('settled');
    const last = settled.payments[0];
    const res = await u.del(`${api}/debts/${d.id}/payments/${last.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ paidAmount: 100000, remaining: 200000, status: 'open' });
    expect(await debtTxs(u)).toHaveLength(2);
    expect(await balance(u)).toBe(-200000);
  });

  test('T71 repaying a borrowed debt → EXPENSE tx; settled when fully repaid', async () => {
    const u = await newUser('debt');
    const d = (await borrow(u)).body;
    const res = await pay(u, d.id, 400000);
    expect(res.body.status).toBe('settled');
    expect(await balance(u)).toBe(0); // +400k borrowed − 400k repaid
    expect((await debtTxs(u)).filter((t) => t.type === 'expense')).toHaveLength(1);
  });

  test('T72 edit debt: amount/date update the linked tx; amount < paid → 400; balance toggle off removes tx; direction locked after payments', async () => {
    const u = await newUser('debt');
    const d = (await lend(u)).body;
    const body = { personName: 'Friend A', direction: 'lent', amount: 350000, givenOn: '2026-06-03', note: 'more' };
    const upd = await u.put(`${api}/debts/${d.id}`, body);
    expect(upd.status).toBe(200);
    expect(upd.body.amount).toBe(350000);
    const [principal] = await debtTxs(u);
    expect(principal).toMatchObject({ amount: 350000, occurredOn: '2026-06-03' });
    expect(await balance(u)).toBe(-350000);

    await pay(u, d.id, 200000);
    const below = await u.put(`${api}/debts/${d.id}`, { ...body, amount: 150000 });
    expect(below.status).toBe(400);
    expect(below.body.error.code).toBe('AMOUNT_BELOW_PAID');
    const flip = await u.put(`${api}/debts/${d.id}`, { ...body, direction: 'borrowed' });
    expect(flip.status).toBe(400);
    expect(flip.body.error.code).toBe('DIRECTION_LOCKED');

    const off = await u.put(`${api}/debts/${d.id}`, { ...body, recordInBalance: false });
    expect(off.status).toBe(200);
    expect((await debtTxs(u)).filter((t) => t.type === 'expense')).toHaveLength(0); // principal removed
    expect(await balance(u)).toBe(200000); // only the repayment remains

    const exact = await u.put(`${api}/debts/${d.id}`, { ...body, amount: 200000 });
    expect(exact.body.status).toBe('settled'); // amount lowered to what was paid → settled
  });

  test('T73 deleting a debt removes its payments and ALL linked transactions; balance back to baseline', async () => {
    const u = await newUser('debt');
    const d = (await lend(u)).body;
    await pay(u, d.id, 50000);
    expect((await u.del(`${api}/debts/${d.id}`)).status).toBe(204);
    expect((await u.get(`${api}/debts/${d.id}`)).status).toBe(404);
    expect(await debtTxs(u)).toHaveLength(0);
    expect(await balance(u)).toBe(0);
    const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM debt_payments WHERE debt_id = $1', [d.id]);
    expect(rows[0].n).toBe(0);
  });

  test('T74 list filters + summary (I owe, owed to me, net)', async () => {
    const u = await newUser('debt');
    const a = (await lend(u)).body; // 300k owed to me
    await borrow(u); // 400k I owe
    await lend(u, { personName: 'Friend C', amount: 50000, dueDate: null });
    await pay(u, a.id, 100000);
    const s = (await u.get(`${api}/debts/summary`)).body;
    expect(s).toMatchObject({ iOwe: 400000, owedToMe: 250000, net: -150000, openCount: 3, settledCount: 0 });
    expect((await u.get(`${api}/debts?direction=lent`)).body.data).toHaveLength(2);
    expect((await u.get(`${api}/debts?direction=borrowed&status=open`)).body.data).toHaveLength(1);
    expect((await u.get(`${api}/debts?status=settled`)).body.data).toHaveLength(0);
    expect((await u.get(`${api}/debts?status=paid`)).status).toBe(400);
  });
});

describe('Debts — security, analytics exclusion, validation', () => {
  test('T75 another user’s debt → 404 for read, edit, delete, payments; payment of another debt → 404', async () => {
    const owner = await newUser('debt-owner');
    const thief = await newUser('debt-thief');
    const d = (await lend(owner)).body;
    const p = (await pay(owner, d.id, 1000)).body.payments[0];
    expect((await thief.get(`${api}/debts/${d.id}`)).status).toBe(404);
    expect((await thief.put(`${api}/debts/${d.id}`, { personName: 'x', direction: 'lent', amount: 1, givenOn: '2026-06-01' })).status).toBe(404);
    expect((await thief.del(`${api}/debts/${d.id}`)).status).toBe(404);
    expect((await pay(thief, d.id, 1)).status).toBe(404);
    expect((await thief.del(`${api}/debts/${d.id}/payments/${p.id}`)).status).toBe(404);
    const other = (await lend(owner, { personName: 'Other' })).body;
    expect((await owner.del(`${api}/debts/${other.id}/payments/${p.id}`)).status).toBe(404); // wrong debt
    expect((await thief.get(`${api}/debts`)).body.data).toHaveLength(0);
    expect((await owner.get(`${api}/debts/${d.id}`)).body.paidAmount).toBe(1000); // untouched
  });

  test('T76 debt transactions are excluded from income/expense totals, spending by category, daily series, trend and budgets', async () => {
    const u = await newUser('debt-analytics');
    const food = await categoryId(u, 'Food');
    const salary = await categoryId(u, 'Salary', 'income');
    await u.post(`${api}/transactions`, { type: 'expense', amount: 1000, categoryId: food, occurredOn: '2026-06-05' });
    await u.post(`${api}/transactions`, { type: 'income', amount: 5000, categoryId: salary, occurredOn: '2026-06-01' });
    await u.put(`${api}/budgets`, { categoryId: food, month: '2026-06', limitAmount: 2000 });
    const d = (await lend(u, { givenOn: '2026-06-05' })).body; // 300k expense-type tx
    await borrow(u); // 400k income-type tx
    await pay(u, d.id, 100000); // 100k income-type tx

    const s = (await u.get(`${api}/reports/summary?month=2026-06`)).body;
    expect(s.totals).toMatchObject({ income: 5000, expense: 1000, count: 2 });
    expect(s.topCategories.map((c) => c.name)).toEqual(['Food']);
    expect(s.incomeCategories.map((c) => c.name)).toEqual(['Salary']);
    expect(s.daily.find((x) => x.date === '2026-06-05')).toMatchObject({ expense: 1000 });

    const dash = (await u.get(`${api}/reports/dashboard?month=2026-06&today=2026-06-20`)).body;
    expect(dash.totals).toMatchObject({ income: 5000, expense: 1000 });
    expect(dash.byCategory.map((c) => c.name)).toEqual(['Food']);
    expect(dash.trend.find((t) => t.month === '2026-06')).toMatchObject({ income: 5000, expense: 1000 });
    expect(dash.balance).toBe(5000 - 1000 - 300000 + 400000 + 100000); // balance DOES include debts

    const budgets = (await u.get(`${api}/budgets?month=2026-06`)).body.data;
    expect(budgets[0]).toMatchObject({ spent: 1000, percent: 50 });
    const b = (await u.get(`${api}/reports/budget?month=2026-06&today=2026-06-20`)).body;
    expect(b.unbudgetedSpent).toBe(0);
  });

  test('T77 linked transactions and the system category are protected', async () => {
    const u = await newUser('debt-protect');
    await lend(u);
    const [tx] = await debtTxs(u);
    const edit = await u.put(`${api}/transactions/${tx.id}`, { type: 'expense', amount: 1, categoryId: await categoryId(u, 'Food'), occurredOn: '2026-06-01' });
    expect(edit.status).toBe(409);
    expect(edit.body.error.code).toBe('DEBT_LINKED');
    expect((await u.del(`${api}/transactions/${tx.id}`)).status).toBe(409);

    const cats = (await u.get(`${api}/categories`)).body.data.filter((c) => c.isSystem && c.name === 'Debt / Loan');
    expect(cats.map((c) => `${c.name}:${c.type}`).sort()).toEqual(['Debt / Loan:expense', 'Debt / Loan:income']);
    const sys = cats.find((c) => c.type === 'expense');
    expect((await u.del(`${api}/categories/${sys.id}`)).status).toBe(403);
    expect((await u.put(`${api}/categories/${sys.id}`, { name: 'Hack', emoji: 'x', color: '#000000' })).status).toBe(403);
    const manual = await u.post(`${api}/transactions`, { type: 'expense', amount: 5, categoryId: sys.id, occurredOn: '2026-06-01' });
    expect(manual.status).toBe(400);
    expect(manual.body.error.code).toBe('SYSTEM_CATEGORY');
    expect((await u.put(`${api}/budgets`, { categoryId: sys.id, month: '2026-06', limitAmount: 10 })).status).toBe(400);
  });

  test.each([
    ['T78a missing person name', { personName: '' }, 'personName'],
    ['T78b negative amount', { amount: -5 }, 'amount'],
    ['T78c three decimals', { amount: 1.234 }, 'amount'],
    ['T78d due date before date given', { givenOn: '2026-06-10', dueDate: '2026-06-01' }, 'dueDate'],
    ['T78e invalid direction', { direction: 'gift' }, 'direction'],
    ['T78f note over 200 chars', { note: 'x'.repeat(201) }, 'note'],
  ])('%s → 400 VALIDATION_ERROR', async (_n, patch, field) => {
    const u = await newUser('debt-val');
    const res = await lend(u, patch);
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });

  test('T79 payment validation: zero / 3-decimal amount → 400; date before the debt → 400; unauthenticated → 401', async () => {
    const u = await newUser('debt-val');
    const d = (await lend(u)).body;
    expect((await pay(u, d.id, 0)).status).toBe(400);
    expect((await pay(u, d.id, 1.005)).status).toBe(400);
    expect((await pay(u, d.id, 10, { paidOn: '2026-05-01' })).status).toBe(400);
    expect((await request(app).get(`${api}/debts`)).status).toBe(401);
  });
});
