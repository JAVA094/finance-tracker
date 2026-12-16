import { register } from './auth.js';
import { wakeApi } from './api.js';
import { $, setFieldError, setBusy } from './ui.js';
import { validateEmail, validatePassword, passwordStrength } from './validators.js';
import { applyTheme, passwordToggles, registerServiceWorker, toggleTheme } from './shell.js';

wakeApi();
applyTheme();
registerServiceWorker();
passwordToggles();
$('[data-action=theme]')?.addEventListener('click', toggleTheme);

const form = $('#register-form');
const name = $('#displayName');
const email = $('#email');
const password = $('#password');
const meter = $('#strength');
const meterLabel = $('#strength-label');
const alertBox = $('#form-alert');
const submit = $('#submit');

const checks = {
  displayName: () => (name.value.trim() ? (name.value.trim().length > 60 ? 'At most 60 characters' : null) : 'Tell us what to call you'),
  email: () => validateEmail(email.value),
  password: () => validatePassword(password.value),
};
const inputs = { displayName: name, email, password };

// Validate on blur, re-validate live once a field has shown an error
for (const [key, input] of Object.entries(inputs)) {
  input.addEventListener('blur', () => { if (input.value) setFieldError(input, checks[key]()); });
  input.addEventListener('input', () => { if (input.getAttribute('aria-invalid') === 'true') setFieldError(input, checks[key]()); });
}

password.addEventListener('input', () => {
  const s = passwordStrength(password.value);
  meter.dataset.score = s.score;
  meterLabel.textContent = s.label ? `Password strength: ${s.label}` : '8+ characters with a letter and a number';
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  alertBox.className = 'd-none';
  let firstBad = null;
  for (const [key, input] of Object.entries(inputs)) {
    const err = checks[key]();
    setFieldError(input, err);
    if (err && !firstBad) firstBad = input;
  }
  if (!$('#terms').checked) {
    setFieldError($('#terms'), 'Please accept to continue');
    firstBad = firstBad || $('#terms');
  } else setFieldError($('#terms'), '');
  if (firstBad) { firstBad.focus(); return; }

  setBusy(submit, true, 'Creating account…');
  try {
    await register({ displayName: name.value.trim(), email: email.value.trim(), password: password.value });
    location.replace('app.html#/dashboard');
  } catch (err) {
    setBusy(submit, false);
    if (err.code === 'EMAIL_EXISTS') {
      setFieldError(email, 'This email is already registered — try logging in');
      email.focus();
    } else if (err.details?.length) {
      err.details.forEach((d) => inputs[d.field] && setFieldError(inputs[d.field], `${d.issue[0].toUpperCase()}${d.issue.slice(1)}`));
    } else {
      alertBox.className = 'alert-soft error mb-3';
      alertBox.textContent = err.code === 'RATE_LIMITED' ? 'Too many attempts. Please wait a few minutes.' : err.message;
    }
  }
});
