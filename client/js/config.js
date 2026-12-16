// Where the API lives. Locally the API runs on port 4000 of the SAME hostname,
// so the refresh cookie stays same-site. In production set your Render URL.
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
const PROD_API = 'https://flowly-api.onrender.com/api/v1';

export const API_BASE = LOCAL_HOSTS.includes(location.hostname)
  ? `${location.protocol}//${location.hostname}:4000/api/v1`
  : PROD_API;

/** Public demo account (seeded by `npm run seed:demo`). */
export const DEMO = Object.freeze({ email: 'demo@flowly.app', password: 'Demo1234!' });
