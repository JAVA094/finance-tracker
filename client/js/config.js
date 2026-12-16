// Single source of truth for where the API lives. No secrets belong in this file —
// everything in client/ is public.
//
// Locally the API runs on port 4000 of the SAME hostname (localhost / 127.0.0.1).
// In production the API serves this frontend itself, so the API is just '/api/v1'
// on the same origin (first-party cookie, no CORS).
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

export const API_BASE_URL = LOCAL_HOSTS.includes(location.hostname)
  ? `${location.protocol}//${location.hostname}:4000/api/v1`
  : '/api/v1';

/** Public demo account (seeded by `npm run seed:demo`) — intentionally shown on the login page. */
export const DEMO = Object.freeze({ email: 'demo@flowly.app', password: 'Demo1234!' });
