// fetch() wrapper: JSON in/out, Bearer token, transparent token refresh.
// The access token lives ONLY in memory (never localStorage) to limit XSS impact;
// the refresh token is an HttpOnly cookie the JS cannot read.
import { API_BASE } from './config.js';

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

async function toError(res) {
  let body = {};
  try { body = await res.json(); } catch { /* non-JSON */ }
  const e = body.error || {};
  return new ApiError(res.status, e.code || `HTTP_${res.status}`, e.message || res.statusText || 'Request failed', e.details);
}

async function send(path, { method = 'GET', body, query, auth = true, signal } = {}) {
  const url = new URL(API_BASE + path);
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
  try {
    return await fetch(url, { method, headers, body: payload, credentials: 'include', signal });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', navigator.onLine
      ? 'Can’t reach the server. If it was asleep, it’s waking up — try again in a few seconds.'
      : 'You’re offline. Check your connection and try again.');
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

/** Core request: on an expired access token, refresh once and retry. */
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

export const api = {
  get: (path, query, opts) => request(path, { ...opts, query }),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  del: (path, body) => request(path, { method: 'DELETE', body }),
  blob: async (path, query) => (await request(path, { query, raw: true })).blob(),
};
