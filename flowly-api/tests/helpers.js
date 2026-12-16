const request = require('supertest');
const { createApp } = require('../src/app');

const app = createApp();
const ORIGIN = 'http://localhost:5173';
let n = 0;

/** Registers a fresh user and returns { token, cookie, user, agent helpers }. */
async function newUser(prefix = 'user') {
  n += 1;
  const email = `${prefix}${n}_${Date.now()}@test.dev`;
  const res = await request(app).post('/api/v1/auth/register').send({ email, displayName: `${prefix} ${n}`, password: 'S3cure!pass' });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  const token = res.body.accessToken;
  const cookie = res.headers['set-cookie'].find((c) => c.startsWith('rt='));
  const auth = (req) => req.set('Authorization', `Bearer ${token}`);
  return {
    email,
    token,
    cookie,
    user: res.body.user,
    get: (url) => auth(request(app).get(url)),
    post: (url, body) => auth(request(app).post(url)).send(body),
    put: (url, body) => auth(request(app).put(url)).send(body),
    patch: (url, body) => auth(request(app).patch(url)).send(body),
    del: (url, body) => auth(request(app).delete(url)).send(body),
  };
}

async function categoryId(u, name, type = 'expense') {
  const res = await u.get('/api/v1/categories');
  return res.body.data.find((c) => c.name === name && c.type === type).id;
}

const rtValue = (cookie) => cookie.split(';')[0];
const today = () => new Date().toISOString().slice(0, 10);

module.exports = { app, request, newUser, categoryId, rtValue, today, ORIGIN };
