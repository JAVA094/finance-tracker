import { login, restoreSession } from './auth.js';
import { wakeApi } from './api.js';
import { DEMO } from './config.js';
import { $, setFieldError, setBusy, prefersReducedMotion } from './ui.js';
import { validateEmail } from './validators.js';
import { applyTheme, passwordToggles, registerServiceWorker, toggleTheme } from './shell.js';

wakeApi();
applyTheme();
registerServiceWorker();
passwordToggles();
$('[data-action=theme]')?.addEventListener('click', toggleTheme);

const params = new URLSearchParams(location.search);
const next = params.get('next') && /^#\/[a-z]+/.test(params.get('next')) ? params.get('next') : '#/dashboard';
const form = $('#login-form');
const email = $('#email');
const password = $('#password');
const alertBox = $('#form-alert');
const submit = $('#submit');

function showAlert(message, kind = 'error') {
  alertBox.className = `alert-soft ${kind} mb-3`;
  alertBox.textContent = message;
}
if (params.has('expired')) showAlert('Your session expired. Please log in again.', 'info');
if (params.has('loggedout')) showAlert('You’ve been logged out. See you soon 👋', 'info');
if (params.has('registered')) showAlert('Account created! Log in to continue.', 'info');

// Already signed in (valid refresh cookie)? Skip the form.
restoreSession().then((user) => { if (user) location.replace(`app.html${next}`); });

/** Types the demo credentials into the form (visible auto-fill), then focuses Sign in. */
async function fillDemo({ autoSubmit = false } = {}) {
  setFieldError(email, '');
  setFieldError(password, '');
  const typeInto = async (input, text) => {
    input.value = '';
    if (prefersReducedMotion()) { input.value = text; return; }
    for (const ch of text) {
      input.value += ch;
      await new Promise((r) => setTimeout(r, 22));
    }
  };
  await typeInto(email, DEMO.email);
  await typeInto(password, DEMO.password);
  showAlert('Demo account filled in — press “Log in” to explore with sample data.', 'info');
  submit.focus();
  if (autoSubmit) form.requestSubmit();
}
$('#demo-fill').addEventListener('click', () => fillDemo());
$('#demo-enter').addEventListener('click', () => fillDemo({ autoSubmit: true }));
if (params.has('demo')) fillDemo();

email.addEventListener('blur', () => setFieldError(email, email.value ? validateEmail(email.value) : ''));

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  alertBox.className = 'd-none';
  const emailErr = validateEmail(email.value);
  const pwErr = password.value ? null : 'Password is required';
  setFieldError(email, emailErr);
  setFieldError(password, pwErr);
  if (emailErr || pwErr) { (emailErr ? email : password).focus(); return; }

  setBusy(submit, true, 'Logging in…');
  try {
    await login(email.value.trim(), password.value);
    location.replace(`app.html${next}`);
  } catch (err) {
    setBusy(submit, false);
    if (err.code === 'RATE_LIMITED') showAlert('Too many attempts. Please wait a few minutes and try again.');
    else if (err.code === 'VALIDATION_ERROR') showAlert('Please check your email and password.');
    else showAlert(err.message);
    password.select();
  }
});
