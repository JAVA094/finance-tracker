const jwt = require('jsonwebtoken');
const { app, request, newUser, rtValue, ORIGIN } = require('../helpers');
const { pool } = require('../../src/db/pool');

afterAll(() => pool.end());
const api = '/api/v1';

describe('Auth', () => {
  test('T01 register → 201, HttpOnly refresh cookie, 14 default + 4 system categories, bcrypt hash stored', async () => {
    const email = `t01_${Date.now()}@test.dev`;
    const res = await request(app).post(`${api}/auth/register`).send({ email, displayName: 'Javohir', password: 'S3cure!pass' });
    expect(res.status).toBe(201);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user).toMatchObject({ email, displayName: 'Javohir', currency: 'UZS' });
    expect(res.body.user.passwordHash).toBeUndefined();
    const cookie = res.headers['set-cookie'][0];
    expect(cookie).toMatch(/^rt=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
    const cats = await request(app).get(`${api}/categories`).set('Authorization', `Bearer ${res.body.accessToken}`);
    expect(cats.body.data).toHaveLength(18);
    expect(cats.body.data.filter((c) => c.isSystem)).toHaveLength(4); // Debt / Loan + Savings (income + expense)
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE email = $1', [email]);
    expect(rows[0].password_hash).toMatch(/^\$2[aby]\$\d{2}\$/); // bcrypt, never plain text
  });

  test('T02 duplicate email (any case) → 409 EMAIL_EXISTS', async () => {
    const u = await newUser();
    const res = await request(app).post(`${api}/auth/register`).send({ email: u.email.toUpperCase(), displayName: 'X', password: 'S3cure!pass' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_EXISTS');
  });

  test('T03 invalid email → 400 with field-level details', async () => {
    const res = await request(app).post(`${api}/auth/register`).send({ email: 'not-an-email', displayName: 'X', password: 'S3cure!pass' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'email' })]));
  });

  test('T04 weak password (no digit) → 400', async () => {
    const res = await request(app).post(`${api}/auth/register`).send({ email: `t04_${Date.now()}@test.dev`, displayName: 'X', password: 'password' });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('password');
  });

  test('T05 login with correct password → 200 + access token + cookie', async () => {
    const u = await newUser();
    const res = await request(app).post(`${api}/auth/login`).send({ email: u.email, password: 'S3cure!pass' });
    expect(res.status).toBe(200);
    expect(res.body.accessToken.split('.')).toHaveLength(3);
    expect(res.headers['set-cookie'][0]).toMatch(/^rt=/);
  });

  test('T06 wrong password and unknown email give the SAME 401 (no account enumeration)', async () => {
    const u = await newUser();
    const wrong = await request(app).post(`${api}/auth/login`).send({ email: u.email, password: 'Wrong123!' });
    const unknown = await request(app).post(`${api}/auth/login`).send({ email: 'nobody@test.dev', password: 'Wrong123!' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  test('T07 protected route without token → 401 TOKEN_MISSING', async () => {
    const res = await request(app).get(`${api}/me`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_MISSING');
  });

  test('T08 tampered JWT (changed sub) → 401 TOKEN_INVALID', async () => {
    const u = await newUser();
    const [h, p, s] = u.token.split('.');
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
    payload.sub = '1';
    const forged = `${h}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${s}`;
    const res = await request(app).get(`${api}/me`).set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_INVALID');
  });

  test('T09 expired JWT → 401 TOKEN_EXPIRED', async () => {
    const expired = jwt.sign({}, process.env.JWT_ACCESS_SECRET, { subject: '1', issuer: 'flowly-api', audience: 'flowly-client', expiresIn: -10 });
    const res = await request(app).get(`${api}/me`).set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });

  test('T10 unsigned "alg: none" token is rejected', async () => {
    const none = jwt.sign({ sub: '1', iss: 'flowly-api', aud: 'flowly-client' }, null, { algorithm: 'none' });
    const res = await request(app).get(`${api}/me`).set('Authorization', `Bearer ${none}`);
    expect(res.status).toBe(401);
  });

  test('T11 refresh rotates the token; replaying the old one revokes ALL sessions', async () => {
    const u = await newUser();
    const first = await request(app).post(`${api}/auth/refresh`).set('Cookie', rtValue(u.cookie));
    expect(first.status).toBe(200);
    const newCookie = first.headers['set-cookie'].find((c) => c.startsWith('rt='));
    expect(rtValue(newCookie)).not.toBe(rtValue(u.cookie));

    const replay = await request(app).post(`${api}/auth/refresh`).set('Cookie', rtValue(u.cookie));
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('REFRESH_REUSED');

    const afterReuse = await request(app).post(`${api}/auth/refresh`).set('Cookie', rtValue(newCookie));
    expect(afterReuse.status).toBe(401); // the legitimate new token was revoked too
  });

  test('T12 logout → 204, then refresh with the same cookie → 401', async () => {
    const u = await newUser();
    const out = await request(app).post(`${api}/auth/logout`).set('Cookie', rtValue(u.cookie));
    expect(out.status).toBe(204);
    const res = await request(app).post(`${api}/auth/refresh`).set('Cookie', rtValue(u.cookie));
    expect(res.status).toBe(401);
  });

  test('T13 refresh from a disallowed Origin → 403 (CSRF defence)', async () => {
    const u = await newUser();
    const res = await request(app).post(`${api}/auth/refresh`).set('Cookie', rtValue(u.cookie)).set('Origin', 'https://evil.example');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
  });

  test('T14 refresh without cookie → 401 REFRESH_MISSING', async () => {
    const res = await request(app).post(`${api}/auth/refresh`).set('Origin', ORIGIN);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('REFRESH_MISSING');
  });

  test('T15 change password: wrong current → 400; success → 204 and old password stops working', async () => {
    const u = await newUser();
    const bad = await u.put(`${api}/me/password`, { currentPassword: 'nope1234', newPassword: 'N3wPassword!' });
    expect(bad.status).toBe(400);
    const ok = await u.put(`${api}/me/password`, { currentPassword: 'S3cure!pass', newPassword: 'N3wPassword!' });
    expect(ok.status).toBe(204);
    expect((await request(app).post(`${api}/auth/login`).send({ email: u.email, password: 'S3cure!pass' })).status).toBe(401);
    expect((await request(app).post(`${api}/auth/login`).send({ email: u.email, password: 'N3wPassword!' })).status).toBe(200);
  });

  test('T16 PATCH /me updates name and currency; invalid currency → 400', async () => {
    const u = await newUser();
    const ok = await u.patch(`${api}/me`, { displayName: 'New Name', currency: 'USD' });
    expect(ok.status).toBe(200);
    expect(ok.body.user).toMatchObject({ displayName: 'New Name', currency: 'USD' });
    expect((await u.patch(`${api}/me`, { currency: 'BTC' })).status).toBe(400);
  });

  test('T17 delete account → 204 and all data is gone (cascade)', async () => {
    const u = await newUser();
    const catId = (await u.get(`${api}/categories`)).body.data[0].id;
    await u.post(`${api}/transactions`, { type: 'expense', amount: 10, categoryId: catId, occurredOn: '2026-01-05' });
    const res = await u.del(`${api}/me`, { password: 'S3cure!pass' });
    expect(res.status).toBe(204);
    const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM users WHERE email = $1', [u.email]);
    expect(rows[0].n).toBe(0);
    expect((await request(app).post(`${api}/auth/login`).send({ email: u.email, password: 'S3cure!pass' })).status).toBe(401);
  });

  test('T18 shared demo account cannot change password or be deleted (403)', async () => {
    const email = (process.env.DEMO_EMAIL || 'demo@flowly.app').toLowerCase();
    await pool.query('DELETE FROM users WHERE email = $1', [email]);
    const reg = await request(app).post(`${api}/auth/register`).send({ email, displayName: 'Demo', password: 'Demo1234!' });
    const auth = { Authorization: `Bearer ${reg.body.accessToken}` };
    const pw = await request(app).put(`${api}/me/password`).set(auth).send({ currentPassword: 'Demo1234!', newPassword: 'Hacked123!' });
    expect(pw.status).toBe(403);
    const del = await request(app).delete(`${api}/me`).set(auth).send({ password: 'Demo1234!' });
    expect(del.status).toBe(403);
  });
});
