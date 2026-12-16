// Minimal hash router: #/dashboard, #/transactions …
// Each page exports render(container, ctx) → cleanup function (optional).
//
// Cancellation-safe: every navigation gets a sequence number. A page render that
// finishes AFTER the user has already navigated elsewhere is "stale": its cleanup
// runs immediately and it must not create charts or touch the DOM (ctx.isCurrent()).
import { destroyAll } from './charts.js';
import { $$ } from './ui.js';

const routes = new Map();
let cleanup = null;
let container;
let seq = 0;

export function defineRoute(path, { title, load }) {
  routes.set(path, { title, load });
}

export function currentPath() {
  return location.hash.replace(/^#/, '').split('?')[0] || '/dashboard';
}

export function hashQuery() {
  return new URLSearchParams(location.hash.split('?')[1] || '');
}

function runCleanup() {
  const fn = cleanup;
  cleanup = null;
  if (typeof fn === 'function') {
    try { fn(); } catch (err) { console.error('[router] cleanup failed', err); }
  }
}

async function render() {
  const my = ++seq;
  const isCurrent = () => my === seq;
  const path = currentPath();
  const route = routes.get(path) || routes.get('/dashboard');

  runCleanup();
  // Close any open sheet/modal: otherwise its backdrop would sit on top of the new page
  // (e.g. pressing the browser Back button while a sheet is open).
  document.querySelectorAll('.modal.show').forEach((m) => window.bootstrap?.Modal.getInstance(m)?.hide());
  destroyAll(); // every Chart.js instance of the previous page is destroyed before its canvas goes away
  document.title = `${route.title} · Flowly`;
  $$('[data-nav]').forEach((a) => {
    if (a.dataset.nav === path) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  container.replaceChildren();
  window.scrollTo({ top: 0 });

  const mod = await route.load();
  if (!isCurrent()) return;
  const result = await mod.render(container, { isCurrent });
  if (!isCurrent()) {
    // Navigated away while this page was loading: discard it completely.
    if (typeof result === 'function') result();
    return;
  }
  cleanup = result;

  // Move focus to the page heading for screen-reader users (SPA navigation).
  const h1 = container.querySelector('h1');
  // …unless the page already moved focus somewhere meaningful (e.g. a deep-linked goal).
  if (h1 && !container.contains(document.activeElement) && document.activeElement !== document.body && !document.querySelector('.modal.show')) {
    h1.setAttribute('tabindex', '-1');
    h1.focus({ preventScroll: true });
  }
}

export function rerender() {
  return render();
}

export function startRouter(el) {
  container = el;
  window.addEventListener('hashchange', render);
  if (!location.hash) history.replaceState(null, '', '#/dashboard');
  return render();
}
