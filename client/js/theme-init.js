// Runs synchronously in <head> (external file — CSP forbids inline scripts) so the
// correct theme is applied before first paint (no flash). Dark-first by default.
(function () {
  var pref = null;
  try { pref = localStorage.getItem('flowly-theme'); } catch { /* storage blocked */ }
  var theme = pref === 'light' || pref === 'dark'
    ? pref
    : pref === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.setAttribute('data-bs-theme', theme);
})();
