'use strict';
const env = require('../config/env');
const AppError = require('../utils/AppError');

/**
 * CSRF defence for cookie-authenticated endpoints (/auth/refresh, /auth/logout):
 * when a browser sends an Origin header it must be this server's own origin (the
 * frontend is served from here) or on the CORS allow-list.
 */
function requireAllowedOrigin(req, _res, next) {
  const origin = req.get('origin');
  const selfOrigin = `${req.protocol}://${req.get('host')}`; // req.protocol honours 'trust proxy' on Render
  if (origin && origin !== selfOrigin && !env.corsOrigins.includes(origin)) {
    return next(AppError.forbidden('Origin not allowed', 'ORIGIN_NOT_ALLOWED'));
  }
  return next();
}

module.exports = { requireAllowedOrigin };
