'use strict';
const bcrypt = require('bcrypt');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { pool, withTransaction } = require('../db/pool');
const users = require('../repositories/userRepository');
const categories = require('../repositories/categoryRepository');
const refreshTokens = require('../repositories/refreshTokenRepository');
const { signAccessToken, generateRefreshToken, hashRefreshToken } = require('../utils/tokens');

// Pre-computed hash used when an email is unknown, so login takes the same time
// either way (prevents account enumeration through response timing).
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-real-password', env.BCRYPT_COST);

const DEMO_EMAIL = (process.env.DEMO_EMAIL || 'demo@flowly.app').toLowerCase();
const isDemoUser = (user) => user && user.email === DEMO_EMAIL;

/** Issues an access token and a new refresh token (stored hashed). */
async function issueTokens(userId, db) {
  const refreshToken = generateRefreshToken();
  await refreshTokens.insert(db, {
    userId,
    tokenHash: hashRefreshToken(refreshToken),
    expiresAt: new Date(Date.now() + env.refreshTtlMs),
  });
  return { accessToken: signAccessToken(userId), refreshToken };
}

/**
 * Creates the user and seeds default categories in ONE transaction,
 * then signs them in.
 */
async function register({ email, displayName, password }) {
  const passwordHash = await bcrypt.hash(password, env.BCRYPT_COST);
  try {
    return await withTransaction(async (client) => {
      const user = await users.create(client, { email, displayName, passwordHash });
      await categories.insertDefaults(client, user.id);
      const tokens = await issueTokens(user.id, client);
      return { user, ...tokens };
    });
  } catch (err) {
    if (err.code === '23505') throw AppError.conflict('EMAIL_EXISTS', 'An account with this email already exists');
    throw err;
  }
}

async function login({ email, password }) {
  const user = await users.findByEmail(email);
  const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
  if (!user || !ok) {
    // Same message for unknown email and wrong password.
    throw AppError.unauthorized('Email or password is incorrect', 'INVALID_CREDENTIALS');
  }
  await refreshTokens.deleteExpiredForUser(user.id);
  const tokens = await issueTokens(user.id, pool);
  delete user.passwordHash;
  return { user, ...tokens };
}

/**
 * Refresh-token rotation with reuse detection.
 * A revoked token being presented again means it was stolen (or replayed):
 * every session of that user is revoked.
 */
async function refresh(rawToken) {
  if (!rawToken) throw AppError.unauthorized('No refresh token', 'REFRESH_MISSING');
  const tokenHash = hashRefreshToken(rawToken);

  const outcome = await withTransaction(async (client) => {
    const record = await refreshTokens.findByHashForUpdate(client, tokenHash);
    if (!record) return { error: 'REFRESH_INVALID' };
    if (record.revokedAt) {
      await refreshTokens.revokeAllForUser(client, record.userId);
      return { error: 'REFRESH_REUSED' };
    }
    if (new Date(record.expiresAt) <= new Date()) return { error: 'REFRESH_EXPIRED' };

    await refreshTokens.revoke(client, record.id);
    const tokens = await issueTokens(record.userId, client);
    const user = await users.findById(record.userId, client);
    return { user, ...tokens };
  });

  if (outcome.error === 'REFRESH_REUSED') {
    throw AppError.unauthorized('Session was revoked for security reasons. Please log in again.', outcome.error);
  }
  if (outcome.error) throw AppError.unauthorized('Session expired. Please log in again.', outcome.error);
  return outcome;
}

async function logout(rawToken) {
  if (rawToken) await refreshTokens.revokeByHash(hashRefreshToken(rawToken));
}

async function getMe(userId) {
  const user = await users.findById(userId);
  if (!user) throw AppError.unauthorized('Account no longer exists', 'USER_NOT_FOUND');
  return user;
}

async function updateMe(userId, changes) {
  const user = await users.updateProfile(userId, changes);
  if (!user) throw AppError.unauthorized('Account no longer exists', 'USER_NOT_FOUND');
  return user;
}

async function verifyPassword(userId, password) {
  const user = await users.findWithHashById(userId);
  if (!user) throw AppError.unauthorized('Account no longer exists', 'USER_NOT_FOUND');
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) throw AppError.badRequest('Current password is incorrect', [{ field: 'currentPassword', issue: 'is incorrect' }], 'WRONG_PASSWORD');
  return user;
}

/**
 * Changes the password, revokes every existing session (other devices are signed out)
 * and returns a fresh refresh token for the current device.
 */
async function changePassword(userId, { currentPassword, newPassword }) {
  const user = await verifyPassword(userId, currentPassword);
  if (isDemoUser(user)) throw AppError.forbidden('The demo account password cannot be changed', 'DEMO_READ_ONLY');
  const passwordHash = await bcrypt.hash(newPassword, env.BCRYPT_COST);
  return withTransaction(async (client) => {
    await users.updatePassword(client, userId, passwordHash);
    await refreshTokens.revokeAllForUser(client, userId);
    return issueTokens(userId, client);
  });
}

async function deleteAccount(userId, password) {
  const user = await verifyPassword(userId, password);
  if (isDemoUser(user)) throw AppError.forbidden('The demo account cannot be deleted', 'DEMO_READ_ONLY');
  await users.remove(userId);
}

module.exports = { register, login, refresh, logout, getMe, updateMe, changePassword, deleteAccount, DEMO_EMAIL };
