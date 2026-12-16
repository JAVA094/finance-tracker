import { applyTheme, registerServiceWorker, toggleTheme } from './shell.js';
import { wakeApi } from './api.js';
import { $ } from './ui.js';

wakeApi(); // start waking a sleeping API while the visitor reads the page
applyTheme();
registerServiceWorker();
$('[data-action=theme]')?.addEventListener('click', toggleTheme);
$('#year').textContent = new Date().getFullYear();
if (new URLSearchParams(location.search).has('deleted')) {
  $('#deleted-note').classList.remove('d-none');
}
