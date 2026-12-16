// Entry point for the authenticated app (app.html).
import { onAuthLost, wakeApi } from './api.js';
import { restoreSession, logout, clearSessionHint } from './auth.js';
import { store } from './state.js';
import { el, $, $$, toast } from './ui.js';
import { defineRoute, startRouter, rerender } from './router.js';
import { openTxSheet } from './components/txSheet.js';
import { applyTheme, toggleTheme, loadCategories, registerServiceWorker, offlineBanner } from './shell.js';

wakeApi();
applyTheme();
registerServiceWorker();
offlineBanner();

// 1. Session: the access token lives in memory, so restore it from the refresh cookie.
const user = await restoreSession();
if (!user) {
  location.replace(`login.html?next=${encodeURIComponent(location.hash || '#/dashboard')}`);
  throw new Error('redirecting to login'); // stop module evaluation
}
store.set('user', user);

let redirecting = false;
onAuthLost(() => {
  if (redirecting) return;
  redirecting = true;
  clearSessionHint();
  toast('Your session ended — please log in again', 'warning');
  setTimeout(() => location.replace('login.html?expired=1'), 900);
});

// 2. Shell bits that show the user
function paintUser(u) {
  $$('[data-user-name]').forEach((n) => { n.textContent = u.displayName; });
  $$('[data-user-email]').forEach((n) => { n.textContent = u.email; });
  $$('[data-user-initial]').forEach((n) => { n.textContent = (u.displayName.trim()[0] || '?').toUpperCase(); });
}
paintUser(user);
store.on('user', paintUser);

// 3. Actions wired by data attributes (no inline handlers — CSP)
$$('[data-action=add]').forEach((b) => b.addEventListener('click', () => {
  b.classList.remove('bounce');
  void b.offsetWidth;
  b.classList.add('bounce');
  openTxSheet();
}));
$$('[data-action=theme]').forEach((b) => b.addEventListener('click', toggleTheme));
$$('[data-action=logout]').forEach((b) => b.addEventListener('click', async () => {
  await logout();
  location.replace('login.html?loggedout=1');
}));
// Keyboard shortcut: "n" opens the add sheet (when not typing)
document.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && !document.querySelector('.modal.show')) {
    e.preventDefault();
    openTxSheet();
  }
});
// Theme changes repaint charts (they read CSS variables)
store.on('theme', () => rerender());

// 4. Data + routes
try {
  await loadCategories();
} catch {
  toast('Couldn’t load categories', 'error');
}

defineRoute('/dashboard', { title: 'Dashboard', load: () => import('./pages/dashboard.js') });
defineRoute('/transactions', { title: 'Transactions', load: () => import('./pages/transactions.js') });
defineRoute('/budgets', { title: 'Budgets', load: () => import('./pages/budgets.js') });
defineRoute('/debts', { title: 'Debts', load: () => import('./pages/debts.js') });
defineRoute('/goals', { title: 'Goals', load: () => import('./pages/goals.js') });
defineRoute('/reports', { title: 'Reports', load: () => import('./pages/reports.js') });
defineRoute('/recurring', { title: 'Recurring', load: () => import('./pages/recurring.js') });
defineRoute('/settings', { title: 'Settings', load: () => import('./pages/settings.js') });

document.body.classList.remove('booting');
$('#boot')?.remove();
startRouter($('#view'));

void el;
