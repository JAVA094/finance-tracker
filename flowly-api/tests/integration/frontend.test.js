// The API also serves the static frontend (client/) so production is a single origin.
const { app, request, newUser, rtValue } = require('../helpers');
const { pool } = require('../../src/db/pool');

afterAll(() => pool.end());

describe('Single origin: frontend served by Express', () => {
  test('GET / → client/index.html with the page CSP', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('<title>');
    const csp = res.headers['content-security-policy'];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  test('static assets are served (JS, CSS, service worker)', async () => {
    for (const p of ['/js/api.js', '/css/app.css', '/sw.js', '/app.html']) {
      const res = await request(app).get(p);
      expect(res.status).toBe(200);
    }
  });

  test('unknown non-API GET falls back to index.html', async () => {
    const res = await request(app).get('/some/client/route');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
  });

  test('unknown /api/v1/* path is still a JSON 404 with the strict API CSP', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
  });

  test('API responses keep the strict CSP', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.headers['content-security-policy']).toBe("default-src 'none';frame-ancestors 'none'");
  });

  test('refresh from the server’s own origin is allowed (same-origin frontend)', async () => {
    const u = await newUser('sameorigin');
    const agent = request(app);
    const host = '127.0.0.1:4000';
    const res = await agent.post('/api/v1/auth/refresh').set('Host', host).set('Origin', `http://${host}`).set('Cookie', rtValue(u.cookie));
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.headers['set-cookie'].join(';')).toMatch(/SameSite=Lax/i);
  });
});
