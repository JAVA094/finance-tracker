'use strict';
const env = require('../config/env');
const auth = require('../services/authService');

const COOKIE = 'rt';
const COOKIE_PATH = '/api/v1/auth';

/**
 * Refresh cookie: HttpOnly (no JS access), Secure + SameSite=None in production
 * (frontend and API are on different sites), scoped to /api/v1/auth only.
 * In local development both run on "localhost" (same site), so Lax over http works.
 */
function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProd,
    sameSite: env.isProd ? 'none' : 'lax',
    path: COOKIE_PATH,
    maxAge: env.refreshTtlMs,
  };
}

const setRefreshCookie = (res, token) => res.cookie(COOKIE, token, cookieOptions());
const clearRefreshCookie = (res) => {
  const { maxAge: _maxAge, ...opts } = cookieOptions();
  res.clearCookie(COOKIE, opts);
};

async function register(req, res) {
  const { user, accessToken, refreshToken } = await auth.register(req.valid.body);
  setRefreshCookie(res, refreshToken);
  res.status(201).location('/api/v1/me').json({ accessToken, user });
}

async function login(req, res) {
  const { user, accessToken, refreshToken } = await auth.login(req.valid.body);
  setRefreshCookie(res, refreshToken);
  res.json({ accessToken, user });
}

async function refresh(req, res) {
  try {
    const { user, accessToken, refreshToken } = await auth.refresh(req.cookies[COOKIE]);
    setRefreshCookie(res, refreshToken);
    res.json({ accessToken, user });
  } catch (err) {
    clearRefreshCookie(res);
    throw err;
  }
}

async function logout(req, res) {
  await auth.logout(req.cookies[COOKIE]);
  clearRefreshCookie(res);
  res.status(204).end();
}

async function getMe(req, res) {
  res.json({ user: await auth.getMe(req.userId) });
}

async function updateMe(req, res) {
  res.json({ user: await auth.updateMe(req.userId, req.valid.body) });
}

async function changePassword(req, res) {
  const { refreshToken } = await auth.changePassword(req.userId, req.valid.body);
  setRefreshCookie(res, refreshToken);
  res.status(204).end();
}

async function deleteMe(req, res) {
  await auth.deleteAccount(req.userId, req.valid.body.password);
  clearRefreshCookie(res);
  res.status(204).end();
}

module.exports = { register, login, refresh, logout, getMe, updateMe, changePassword, deleteMe };
