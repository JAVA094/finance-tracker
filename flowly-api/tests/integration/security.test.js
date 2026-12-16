const { app, request, newUser, categoryId, ORIGIN } = require('../helpers');
const { pool } = require('../../src/db/pool');

afterAll(() => pool.end());
const api = '/api/v1';

describe('Security', () => {
  let a;
  let b;
  let aTx;
  beforeAll(async () => {
    a = await newUser('alice');
    b = await newUser('bob');
    const food = await categoryId(a, 'Food');
    aTx = (await a.post(`${api}/transactions`, { type: 'expense', amount: 500, categoryId: food, occurredOn: '2026-12-01', note: 'Alice secret' })).body;
  });

  test("T40 SQL injection in search (' OR 1=1 --, DROP TABLE) is treated as plain text", async () => {
    const res = await b.get(`${api}/transactions?q=${encodeURIComponent("' OR 1=1 --")}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0); // Bob still sees nothing of Alice's
    const drop = await a.get(`${api}/transactions?q=${encodeURIComponent("'; DROP TABLE transactions; --")}`);
    expect(drop.status).toBe(200);
    const { rows } = await pool.query("SELECT to_regclass('public.transactions')::text AS t");
    expect(rows[0].t).toBe('transactions');
  });

  test('T41 SQL injection in path parameter → 400; LIKE wildcards are matched literally', async () => {
    expect((await a.get(`${api}/transactions/1%20OR%201=1`)).status).toBe(400);
    const pct = await a.get(`${api}/transactions?q=%25`);
    expect(pct.body.total).toBe(0); // "%" escaped, not a wildcard
  });

  test('T42 XSS payload in note is stored/returned as inert JSON text; API sends a strict CSP', async () => {
    const food = await categoryId(a, 'Food');
    const payload = '<img src=x onerror=alert(1)><script>alert(1)</script>';
    const res = await a.post(`${api}/transactions`, { type: 'expense', amount: 1, categoryId: food, occurredOn: '2026-12-01', note: payload });
    expect(res.status).toBe(201);
    expect(res.body.note).toBe(payload); // the client renders it with textContent
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  test('T43 IDOR: Bob cannot read / update / delete / fetch receipt of Alice’s transaction (404)', async () => {
    const bobFood = await categoryId(b, 'Food');
    expect((await b.get(`${api}/transactions/${aTx.id}`)).status).toBe(404);
    expect((await b.put(`${api}/transactions/${aTx.id}`, { type: 'expense', amount: 1, categoryId: bobFood, occurredOn: '2026-12-01' })).status).toBe(404);
    expect((await b.del(`${api}/transactions/${aTx.id}`)).status).toBe(404);
    expect((await b.get(`${api}/transactions/${aTx.id}/receipt`)).status).toBe(404);
    const still = await a.get(`${api}/transactions/${aTx.id}`);
    expect(still.body.note).toBe('Alice secret');
  });

  test('T44 IDOR: Bob cannot use Alice’s category, goal or budget (404)', async () => {
    const aliceFood = await categoryId(a, 'Food');
    expect((await b.post(`${api}/transactions`, { type: 'expense', amount: 1, categoryId: aliceFood, occurredOn: '2026-12-01' })).status).toBe(404);
    expect((await b.put(`${api}/categories/${aliceFood}`, { name: 'Pwned', emoji: '💀', color: '#000000' })).status).toBe(404);
    expect((await b.del(`${api}/categories/${aliceFood}`)).status).toBe(404);
    const goal = await a.post(`${api}/goals`, { title: 'Alice goal', targetAmount: 100 });
    expect((await b.patch(`${api}/goals/${goal.body.id}/contribute`, { amount: 1 })).status).toBe(404);
    expect((await b.del(`${api}/goals/${goal.body.id}`)).status).toBe(404);
    const budget = await a.put(`${api}/budgets`, { categoryId: aliceFood, month: '2026-12', limitAmount: 100 });
    expect((await b.del(`${api}/budgets/${budget.body.id}`)).status).toBe(404);
  });

  test('T45 a userId sent in the body is ignored — ownership comes from the verified token', async () => {
    const bobFood = await categoryId(b, 'Food');
    const res = await b.post(`${api}/transactions`, { type: 'expense', amount: 7, categoryId: bobFood, occurredOn: '2026-12-01', userId: a.user.id, user_id: a.user.id });
    expect(res.status).toBe(201);
    const { rows } = await pool.query('SELECT user_id FROM transactions WHERE id = $1', [res.body.id]);
    expect(Number(rows[0].user_id)).toBe(b.user.id);
  });

  test('T46 CORS: allowed origin preflight → 204 + ACAO + credentials; disallowed origin → no ACAO', async () => {
    const ok = await request(app)
      .options(`${api}/transactions`)
      .set('Origin', ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type');
    expect(ok.status).toBe(204);
    expect(ok.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    expect(ok.headers['access-control-allow-headers']).toMatch(/Authorization/);
    expect(ok.headers['access-control-max-age']).toBe('600');
    const evil = await request(app).options(`${api}/transactions`).set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('T47 body larger than 10 kB → 413; malformed JSON → 400', async () => {
    const big = await request(app)
      .post(`${api}/auth/login`)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: 'a@b.cd', password: 'x'.repeat(12000) }));
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    const bad = await request(app).post(`${api}/auth/login`).set('Content-Type', 'application/json').send('{"email":');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('INVALID_JSON');
  });

  test('T48 security headers present, X-Powered-By hidden, unknown route → JSON 404', async () => {
    const res = await request(app).get(`${api}/nope`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-frame-options']).toBeDefined();
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  test('T49 health check reports DB up', async () => {
    const res = await request(app).get(`${api}/health`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'up' });
  });
});
