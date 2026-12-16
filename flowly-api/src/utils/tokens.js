'use strict';
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');

const ISSUER = 'flowly-api';
const AUDIENCE = 'flowly-client';

/** Signs a short-lived access token (HS256, 15 min by default). */
function signAccessToken(userId) {
  return jwt.sign({}, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    subject: String(userId),
    issuer: ISSUER,
    audience: AUDIENCE,
    expiresIn: Math.floor(env.accessTtlMs / 1000),
  });
}

/** Verifies an access token; algorithm pinned to prevent "alg" confusion attacks. */
function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ['HS256'],
    issuer: ISSUER,
    audience: AUDIENCE,
  });
}

/** Opaque, high-entropy refresh token (256 bits). Only its SHA-256 is stored. */
function generateRefreshToken() {
  return crypto.randomBytes(32).toString('base64url');
}

/** HMAC-SHA-256 keyed with the refresh secret, so a DB leak alone cannot forge lookups. */
function hashRefreshToken(token) {
  return crypto.createHmac('sha256', env.JWT_REFRESH_SECRET).update(token).digest('hex');
}

module.exports = { signAccessToken, verifyAccessToken, generateRefreshToken, hashRefreshToken };
