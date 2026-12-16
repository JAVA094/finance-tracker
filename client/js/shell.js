// Shared app-shell helpers: theme, categories cache, PWA install, offline banner.
import { api } from './api.js';
import { store } from './state.js';
import { el } from './ui.js';

// ---- theme
const KEY = 'flowly-theme';
export const getThemePref = () => {
  try { return localStorage.getItem(KEY) || 'dark'; } catch { return 'dark'; }
};
function resolve(pref) {
  if (pref === 'system') return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  return pref === 'light' ? 'light' : 'dark';
}
export function applyTheme(pref = getThemePref()) {
  const theme = resolve(pref);
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.bsTheme = theme;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'light' ? '#F6F5FB' : '#0B0B12');
  store.emit('theme', theme);
}
export function setTheme(pref) {
  try { localStorage.setItem(KEY, pref); } catch { /* ignore */ }
  applyTheme(pref);
}
export function toggleTheme() {
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
}
window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
  if (getThemePref() === 'system') applyTheme('system');
});

// ---- categories cache
export async function loadCategories() {
  const { data } = await api.get('/categories');
  store.set('categories', data);
  return data;
}

// ---- PWA install + service worker
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  store.emit('installable', true);
});
export const canInstall = () => Boolean(deferredPrompt);
export async function installApp() {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
}

export function registerServiceWorker() {
  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
}

export function offlineBanner() {
  const banner = el('div', { class: 'offline-banner d-none', role: 'status', text: 'You’re offline — showing what’s cached. Changes need a connection.' });
  document.body.append(banner);
  const update = () => banner.classList.toggle('d-none', navigator.onLine);
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
}

export function passwordToggles(root = document) {
  root.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    const input = document.getElementById(btn.dataset.togglePassword);
    btn.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', String(show));
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      btn.querySelector('.bi').className = `bi ${show ? 'bi-eye-slash' : 'bi-eye'}`;
    });
  });
}
