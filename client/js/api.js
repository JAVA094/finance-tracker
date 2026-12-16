// fetch() wrapper — the ONLY place the client talks to the API.
// JSON in/out, Bearer token, transparent token refresh, timeout, cold-start notice.
// The access token lives ONLY in memory (never localStorage/sessionStorage) to limit
// XSS impact; the refresh token is an HttpOnly cookie the JS cannot read.
import { API_BASE_URL } from './config.js';
import { toast } from './ui.js';

const TIMEOUT_MS = 60_000; // Render free tier can take ~50 s to wake up
const SLOW_MS = 5_000; // after this, tell the user the server is waking up
// Only these endpoints read or set the refresh cookie. Register sets it too —
// without credentials there the browser would drop the cookie and a fresh
// sign-up would be logged out on the first reload.
const COOKIE_PATHS = new Set(['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout']);

let accessToken = null;
let refreshPromise = null;
const authLostListeners = new Set();

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details || [];
  }
}

export const setAccessToken = (t) => { accessToken = t; };
export const hasAccessToken = () => Boolean(accessToken);
export const onAuthLost = (fn) => authLostListeners.add(fn);

// ---- user-facing notices (one shared toast each, however many requests are in flight)
let slowRequests = 0;
let closeSlowToast = null;
function slowStarted() {
  if (slowRequests++ === 0) closeSlowToast = toast('Server is waking up, please wait…', 'info', { duration: TIMEOUT_MS });
}
function slowEnded() {
  if (--slowRequests === 0) { closeSlowToast?.(); closeSlowToast = null; }
}
let lastNetworkToast = 0;
function networkToast(message) {
  if (Date.now() - lastNetworkToast < 4000) return; // don't stack identical toasts
  lastNetworkToast = Date.now();
  toast(message, 'error', { duration: 6000 });
}

async function toError(res) {
  let body = {};
  try { body = await res.json(); } catch { /* non-JSON */ }
  const e = body.error || {};
  return new ApiError(res.status, e.code || `HTTP_${res.status}`, e.message || res.statusText || 'Request failed', e.details);
}

async function send(path, { method = 'GET', body, query, auth = true, signal } = {}) {
  const url = new URL(API_BASE_URL + path, location.origin); // base needed for the relative '/api/v1'
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
    }
  }
  const headers = { Accept: 'application/json' };
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;

  // Timeout + the caller's own abort signal, combined.
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, TIMEOUT_MS);
  const onCallerAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onCallerAbort, { once: true });
  }
  let slow = false;
  const slowTimer = setTimeout(() => { slow = true; slowStarted(); }, SLOW_MS);

  try {
    return await fetch(url, {
      method,
      headers,
      body: payload,
      credentials: COOKIE_PATHS.has(path) ? 'include' : 'omit',
      signal: ctrl.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError' && !timedOut) throw err; // the caller cancelled — not an error
    const e = timedOut
      ? new ApiError(0, 'TIMEOUT', 'The server is taking too long to respond. Please try again in a moment.')
      : new ApiError(0, 'NETWORK_ERROR', navigator.onLine
        ? 'Can’t reach the server. If it was asleep, it’s waking up — try again in a few seconds.'
        : 'You’re offline. Check your connection and try again.');
    e.notified = true; // toastError() won't show it a second time
    networkToast(e.message);
    throw e;
  } finally {
    clearTimeout(timer);
    clearTimeout(slowTimer);
    if (slow) slowEnded();
    signal?.removeEventListener('abort', onCallerAbort);
  }
}

/** Rotates the refresh cookie and gets a new access token. Single-flight per tab. */
export function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const res = await send('/auth/refresh', { method: 'POST', auth: false });
      if (!res.ok) {
        accessToken = null;
        throw await toError(res);
      }
      const data = await res.json();
      accessToken = data.accessToken;
      return data;
    })().finally(() => { refreshPromise = null; });
  }
  return refreshPromise;
}

const TOKEN_CODES = new Set(['TOKEN_EXPIRED', 'TOKEN_INVALID', 'TOKEN_MISSING']);

/**
 * Core request: on a 401 for an expired/missing access token, refresh ONCE and retry.
 * If that fails, the auth-lost listeners run (app.js redirects to the login page).
 */
export async function request(path, opts = {}) {
  let res = await send(path, opts);
  if (res.status === 401 && opts.auth !== false) {
    const err = await toError(res.clone());
    if (TOKEN_CODES.has(err.code)) {
      try {
        await refreshSession();
      } catch (e) {
        authLostListeners.forEach((fn) => fn(e));
        throw e;
      }
      res = await send(path, opts);
    }
  }
  if (!res.ok) {
    const err = await toError(res);
    if (res.status === 401 && opts.auth !== false) authLostListeners.forEach((fn) => fn(err));
    throw err;
  }
  if (opts.raw) return res;
  if (res.status === 204) return null;
  return res.json();
}

/**
 * Fire-and-forget ping so a sleeping Render instance starts booting while the
 * user is still reading the page. Silent: no toasts, no cookies, errors ignored.
 */
export function wakeApi() {
  fetch(`${API_BASE_URL}/health`, { credentials: 'omit', cache: 'no-store' }).catch(() => {});
}

export const api = {
  get: (path, query, opts) => request(path, { ...opts, query }),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  del: (path, body) => request(path, { method: 'DELETE', body }),
  blob: async (path, query) => (await request(path, { query, raw: true })).blob(),
};
