'use strict';
const env = require('../config/env');
const AppError = require('../utils/AppError');

/**
 * CSRF defence for cookie-authenticated endpoints (/auth/refresh, /auth/logout):
 * when a browser sends an Origin header it must be on the allow-list.
 */
function requireAllowedOrigin(req, _res, next) {
  const origin = req.get('origin');
  if (origin && !env.corsOrigins.includes(origin)) {
    return next(AppError.forbidden('Origin not allowed', 'ORIGIN_NOT_ALLOWED'));
  }
  return next();
}

module.exports = { requireAllowedOrigin };
