'use strict';
const jwt = require('jsonwebtoken');
const AppError = require('../utils/AppError');
const { verifyAccessToken } = require('../utils/tokens');

/**
 * Requires "Authorization: Bearer <accessToken>". Sets req.userId from the
 * verified token — never from the request body — so every query is scoped
 * to the authenticated user (prevents IDOR).
 */
function requireAuth(req, _res, next) {
  const header = req.get('authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(AppError.unauthorized('Missing bearer token', 'TOKEN_MISSING'));
  }
  try {
    const payload = verifyAccessToken(token);
    req.userId = Number(payload.sub);
    return next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      return next(AppError.unauthorized('Access token expired', 'TOKEN_EXPIRED'));
    }
    return next(AppError.unauthorized('Invalid access token', 'TOKEN_INVALID'));
  }
}

module.exports = { requireAuth };
