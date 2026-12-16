import { applyTheme, registerServiceWorker, toggleTheme } from './shell.js';
import { $ } from './ui.js';

applyTheme();
registerServiceWorker();
$('[data-action=theme]')?.addEventListener('click', toggleTheme);
$('#year').textContent = new Date().getFullYear();
if (new URLSearchParams(location.search).has('deleted')) {
  $('#deleted-note').classList.remove('d-none');
}
