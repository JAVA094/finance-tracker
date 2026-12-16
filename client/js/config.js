// Single source of truth for where the API lives. No secrets belong in this file —
// everything in client/ is public.
//
// Locally the API runs on port 4000 of the SAME hostname (localhost / 127.0.0.1),
// so the refresh cookie stays same-site. Everywhere else → the live Render API.
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
const PROD_API_URL = 'https://flowly-api-bekz.onrender.com/api/v1';

export const API_BASE_URL = LOCAL_HOSTS.includes(location.hostname)
  ? `${location.protocol}//${location.hostname}:4000/api/v1`
  : PROD_API_URL;

/** Public demo account (seeded by `npm run seed:demo`) — intentionally shown on the login page. */
export const DEMO = Object.freeze({ email: 'demo@flowly.app', password: 'Demo1234!' });
