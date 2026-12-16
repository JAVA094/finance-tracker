'use strict';
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');
const env = require('./config/env');
const { pool } = require('./db/pool');
const { globalLimiter } = require('./middleware/rateLimit');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');
const r = require('./routes/resources');

// The static frontend (repo-root/client) is served by this same app → one origin.
const CLIENT_DIR = path.resolve(__dirname, '..', '..', 'client');
const isApiPath = (p) => p === '/api' || p.startsWith('/api/');

// JSON responses: nothing may load or frame them.
const apiCsp = helmet.contentSecurityPolicy({
  useDefaults: false,
  directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
});
// HTML pages: everything (Bootstrap, Chart.js, fonts) is self-hosted under client/vendor — no CDN hosts.
const pageCsp = helmet.contentSecurityPolicy({
  useDefaults: false,
  directives: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", 'data:', 'blob:'],
    fontSrc: ["'self'"],
    connectSrc: ["'self'"],
    manifestSrc: ["'self'"],
    workerSrc: ["'self'"],
    frameAncestors: ["'none'"],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
  },
});

/** Builds the Express app (no listen — server.js does that; tests use the app directly). */
function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Render terminates TLS at a proxy; trust exactly one hop so req.ip is the real client.
  if (env.isProd) app.set('trust proxy', 1);

  // 1. Security headers (HSTS, noSniff, frameguard, referrer-policy…) + a CSP per kind of response
  app.use(
    helmet({
      contentSecurityPolicy: false, // set below: strict for /api, page policy for the frontend
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      hsts: env.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
    }),
  );
  app.use((req, res, next) => {
    if (isApiPath(req.path)) return apiCsp(req, res, next);
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    return pageCsp(req, res, next);
  });

  // 2. CORS allow-list — no wildcard because credentials (cookies) are used
  app.use(
    cors({
      origin(origin, cb) {
        // Non-browser clients (curl/Postman) send no Origin; browsers always do cross-origin.
        if (!origin || env.corsOrigins.includes(origin)) return cb(null, true);
        return cb(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Authorization', 'Content-Type'],
      exposedHeaders: ['Location', 'Content-Disposition', 'RateLimit', 'RateLimit-Policy'],
      maxAge: 600,
    }),
  );

  // 3. Body parsing with a small limit, 4. cookies
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());

  // 5. Request logging (method, path, status, time — never bodies or tokens)
  if (!env.isTest) app.use(morgan(env.isProd ? ':remote-addr :method :url :status :res[content-length] - :response-time ms' : 'dev'));

  const api = express.Router();

  // Liveness/readiness for Render — before the rate limiter so health pings never get throttled
  api.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', db: 'up', time: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'degraded', db: 'down' });
    }
  });

  // 6. Global rate limit
  api.use(globalLimiter);

  // 7. Routers
  api.use('/auth', require('./routes/auth'));
  api.use('/me', require('./routes/me'));
  api.use('/transactions', r.transactions);
  api.use('/categories', r.categories);
  api.use('/budgets', r.budgets);
  api.use('/goals', r.goals);
  api.use('/recurring', r.recurring);
  api.use('/reports', r.reports);
  api.use('/debts', r.debts);

  app.use('/api/v1', api);

  // 8. Frontend: static files, then index.html for any other non-API GET (unknown /api/* → JSON 404 below)
  app.use(express.static(CLIENT_DIR));
  app.get(/^(?!\/api(\/|$))/, (_req, res) => res.sendFile(path.join(CLIENT_DIR, 'index.html')));

  // 9. 404 then centralised error handler
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
