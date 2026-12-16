/* Flowly service worker — offline app shell.
   Strategy: network-first for our own static files (always fresh when online,
   cached copy when offline). API calls (/api/…, same origin in production) are never cached. */
const CACHE = 'flowly-shell-v9';
const SHELL = [
  './', 'index.html', 'login.html', 'register.html', 'app.html', 'manifest.webmanifest',
  'css/fonts.css', 'css/tokens.css', 'css/app.css',
  'js/theme-init.js', 'js/config.js', 'js/api.js', 'js/auth.js', 'js/state.js', 'js/format.js', 'js/ui.js',
  'js/validators.js', 'js/charts.js', 'js/router.js', 'js/shell.js', 'js/app.js', 'js/login.js', 'js/register.js', 'js/landing.js',
  'js/components/txSheet.js', 'js/components/monthPicker.js', 'js/components/dashboardDetails.js', 'js/components/chipScroller.js', 'js/components/recentList.js', 'js/components/dayDetail.js',
  'js/pages/dashboard.js', 'js/pages/transactions.js', 'js/pages/budgets.js', 'js/pages/goals.js',
  'js/pages/reports.js', 'js/pages/debts.js', 'js/pages/recurring.js', 'js/pages/settings.js',
  'vendor/bootstrap/bootstrap.min.css', 'vendor/bootstrap/bootstrap.bundle.min.js',
  'vendor/bootstrap-icons/bootstrap-icons.min.css', 'vendor/bootstrap-icons/fonts/bootstrap-icons.woff2',
  'vendor/chart.umd.min.js', 'vendor/confetti.browser.js',
  'vendor/fonts/inter-latin-wght-normal.woff2', 'vendor/fonts/inter-cyrillic-wght-normal.woff2', 'vendor/fonts/space-grotesk-latin-wght-normal.woff2',
  'icons/icon.svg', 'icons/icon-maskable.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // never touch API traffic: other origins (local dev) and /api/ on this origin (production)
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(request, copy));
        }
        return res;
      })
      .catch(() => caches.match(request, { ignoreSearch: true }).then((hit) => hit || caches.match('app.html'))),
  );
});
