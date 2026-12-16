'use strict';
const { rateLimit } = require('express-rate-limit');
const env = require('../config/env');

const handler = (_req, res, _next, options) => {
  res.status(options.statusCode).json({
    error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later.' },
  });
};

const common = {
  windowMs: 15 * 60 * 1000,
  standardHeaders: 'draft-8', // RateLimit / RateLimit-Policy headers (IETF draft)
  legacyHeaders: false,
  handler,
  // Off in tests, except tests/integration/rateLimit.test.js which sets FORCE_RATE_LIMIT.
  skip: () => env.isTest && !process.env.FORCE_RATE_LIMIT,
};

/** Global limit: 100 requests / 15 min per IP. */
const globalLimiter = rateLimit({ ...common, limit: env.GLOBAL_RATE_LIMIT });

/** Strict limit for credential endpoints: 10 / 15 min per IP. */
const authLimiter = rateLimit({ ...common, limit: env.AUTH_RATE_LIMIT });

module.exports = { globalLimiter, authLimiter };
