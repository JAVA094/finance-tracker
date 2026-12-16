// Rate limiting is skipped in the other test files; this file switches it on.
process.env.FORCE_RATE_LIMIT = '1';
const { app, request } = require('../helpers');
const { pool } = require('../../src/db/pool');

afterAll(() => pool.end());

test('T50 11th login attempt within 15 min → 429 RATE_LIMITED with RateLimit headers', async () => {
  const statuses = [];
  let last;
  for (let i = 0; i < 11; i++) {
    last = await request(app).post('/api/v1/auth/login').send({ email: 'brute@test.dev', password: `guess${i}aaa` });
    statuses.push(last.status);
  }
  expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
  expect(last.status).toBe(429);
  expect(last.body.error.code).toBe('RATE_LIMITED');
  expect(last.headers.ratelimit).toBeDefined();
});
