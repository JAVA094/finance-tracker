import { request, refreshSession, setAccessToken } from './api.js';

// Non-secret hint ("this browser has logged in before") so pages don't probe
// /auth/refresh — and log a 401 — for visitors who were never signed in.
// The real credential stays in the HttpOnly cookie; the access token stays in memory.
const HINT = 'flowly-has-session';
const setHint = (on) => {
  try { if (on) localStorage.setItem(HINT, '1'); else localStorage.removeItem(HINT); } catch { /* storage blocked */ }
};
const hasHint = () => {
  try { return localStorage.getItem(HINT) === '1'; } catch { return true; }
};
export const clearSessionHint = () => setHint(false);

export async function login(email, password) {
  const data = await request('/auth/login', { method: 'POST', body: { email, password }, auth: false });
  setAccessToken(data.accessToken);
  setHint(true);
  return data.user;
}

export async function register({ displayName, email, password }) {
  const data = await request('/auth/register', { method: 'POST', body: { displayName, email, password }, auth: false });
  setAccessToken(data.accessToken);
  setHint(true);
  return data.user;
}

export async function logout() {
  try {
    await request('/auth/logout', { method: 'POST', auth: false });
  } catch { /* already logged out */ }
  setAccessToken(null);
  setHint(false);
}

/** On page load the in-memory token is gone: try the HttpOnly refresh cookie. */
export async function restoreSession() {
  if (!hasHint()) return null;
  try {
    const { user } = await refreshSession();
    return user;
  } catch {
    setHint(false);
    return null;
  }
}
