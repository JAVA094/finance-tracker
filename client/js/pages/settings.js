import { api } from '../api.js';
import { store } from '../state.js';
import { logout } from '../auth.js';
import { el, icon, field, openModal, confirmDialog, toast, toastError, setBusy, setFieldError, clearFieldErrors, applyFieldErrors } from '../ui.js';
import { validatePassword, passwordStrength } from '../validators.js';
import { DEMO } from '../config.js';
import { hashQuery } from '../router.js';
import { setTheme, getThemePref, loadCategories, installApp, canInstall } from '../shell.js';

const section = (id, title, iconName, ...children) =>
  el('section', { class: 'card-bento mb-3', id, style: { height: 'auto' }, aria: { labelledby: `${id}-h` } },
    el('h2', { class: 'h5 mb-3 d-flex align-items-center gap-2', id: `${id}-h` }, icon(iconName), title), ...children);

const PALETTE = ['#7C5CFF', '#FF5CAD', '#FF8A5C', '#FFB020', '#C6FF3D', '#3DFFA2', '#3DD6C8', '#5CC8FF', '#6C8CFF', '#9A9AB0'];

function categoryForm(cat, onDone) {
  let type = cat?.type || 'expense';
  const name = field({ label: 'Name', name: 'name', value: cat?.name || '', attrs: { maxlength: '40', required: true, autocomplete: 'off', placeholder: 'e.g. Gym' } });
  const emoji = field({ label: 'Emoji', name: 'emoji', value: cat?.emoji || '✨', attrs: { maxlength: '8', required: true, autocomplete: 'off', style: 'font-size:1.4rem;text-align:center' } });
  const color = field({ label: 'Colour', name: 'color', type: 'color', value: cat?.color || '#7C5CFF' });
  const swatches = el('div', { class: 'chips mb-3' }, PALETTE.map((c) => el('button', { type: 'button', class: 'chip p-0', style: { width: '32px', minHeight: '32px', background: c, borderColor: 'transparent' }, aria: { label: `Colour ${c}` }, onClick: () => { color.input.value = c.toLowerCase(); } })));
  const typeSeg = el('div', { class: 'segmented type-toggle mb-3', role: 'radiogroup', aria: { label: 'Type' } },
    ['expense', 'income'].map((t) => el('button', { type: 'button', role: 'radio', disabled: Boolean(cat), dataset: { value: t }, aria: { checked: String(t === type) }, onClick: () => {
      type = t;
      typeSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.value === t)));
    } }, t === 'expense' ? 'Expense' : 'Income')));
  openModal({
    title: cat ? 'Edit category' : 'New category',
    body: el('div', {}, typeSeg, el('div', { class: 'row g-2' }, el('div', { class: 'col-3' }, emoji.node), el('div', { class: 'col-9' }, name.node)), color.node, swatches),
    submitLabel: cat ? 'Save' : 'Create',
    onSubmit: async () => {
      if (!name.input.value.trim()) { const e = new Error('Name is required'); e.details = [{ field: 'name', issue: 'is required' }]; throw e; }
      const body = { name: name.input.value.trim(), emoji: emoji.input.value.trim() || '✨', color: color.input.value.toUpperCase() };
      if (cat) await api.put(`/categories/${cat.id}`, body);
      else await api.post('/categories', { ...body, type });
      await loadCategories();
      toast(cat ? 'Category updated' : 'Category created');
      onDone();
    },
  });
}

export async function render(view) {
  const user = store.get('user');
  const isDemo = user.email === DEMO.email;

  // ---- profile
  const nameF = field({ label: 'Display name', name: 'displayName', value: user.displayName, attrs: { maxlength: '60', autocomplete: 'nickname', required: true } });
  const emailF = field({ label: 'Email', name: 'email', type: 'email', value: user.email, attrs: { disabled: true, autocomplete: 'email' } });
  const curF = field({ label: 'Currency', name: 'currency', type: 'select', hint: 'Used to display all amounts.' });
  [['UZS', 'UZS — Uzbek so‘m'], ['USD', 'USD — US dollar'], ['EUR', 'EUR — Euro']].forEach(([v, t]) => curF.input.append(el('option', { value: v, text: t, selected: v === user.currency })));
  const saveProfile = el('button', { type: 'submit', class: 'btn btn-primary' }, 'Save profile');
  const profileForm = el('form', { novalidate: true }, nameF.node, emailF.node, curF.node, saveProfile);
  profileForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(profileForm);
    if (!nameF.input.value.trim()) return setFieldError(nameF.input, 'Display name is required');
    setBusy(saveProfile, true);
    try {
      const { user: updated } = await api.patch('/me', { displayName: nameF.input.value.trim(), currency: curF.input.value });
      store.set('user', updated);
      toast('Profile saved');
    } catch (err) {
      if (err.details?.length) applyFieldErrors(profileForm, err.details);
      toastError(err);
    } finally { setBusy(saveProfile, false); }
  });

  // ---- appearance
  const pref = getThemePref();
  const themeSeg = el('div', { class: 'segmented', role: 'radiogroup', aria: { label: 'Theme' }, style: { maxWidth: '420px' } },
    [['dark', '🌙 Dark'], ['light', '☀️ Light'], ['system', '💻 System']].map(([v, t]) => el('button', { type: 'button', role: 'radio', dataset: { value: v }, aria: { checked: String(v === pref) }, onClick: () => {
      setTheme(v);
      themeSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.value === v)));
    } }, t)));

  // ---- categories
  const catList = el('div');
  const renderCats = () => {
    const cats = store.get('categories');
    catList.replaceChildren(...['expense', 'income'].map((type) => el('div', { class: 'mb-3' },
      el('h3', { class: 'h6 muted text-uppercase small fw-bold mb-2', text: type === 'expense' ? 'Expenses' : 'Income' }),
      el('div', { class: 'd-flex flex-column gap-1' }, cats.filter((c) => c.type === type).map((c) =>
        el('div', { class: 'd-flex align-items-center gap-3 p-2 rounded-3', style: { background: 'var(--surface-2)' } },
          el('span', { class: 'cat-emoji', vars: { '--cat': c.color }, 'aria-hidden': 'true', text: c.emoji }),
          el('span', { class: 'flex-grow-1 fw-semibold text-truncate', text: c.name }),
          el('span', { class: 'muted small d-none d-sm-inline', text: `${c.usageCount ?? 0} tx` }),
          c.isSystem ? el('span', { class: 'badge-soft', title: 'Managed automatically by Debts' }, icon('bi-lock'), ' System') : null,
          c.isSystem ? null : el('button', { type: 'button', class: 'btn btn-ghost btn-icon btn-sm', aria: { label: `Edit ${c.name}` }, onClick: () => categoryForm(c, renderCats) }, icon('bi-pencil')),
          c.isSystem ? null : el('button', { type: 'button', class: 'btn btn-ghost btn-icon btn-sm', aria: { label: `Delete ${c.name}` }, onClick: async () => {
            if (!(await confirmDialog(`Delete the “${c.name}” category?`, { title: 'Delete category?' }))) return;
            try { await api.del(`/categories/${c.id}`); await loadCategories(); renderCats(); toast('Category deleted'); } catch (err) { toastError(err); }
          } }, icon('bi-trash3'))))))));
  };
  renderCats();

  // ---- password
  const curPw = field({ label: 'Current password', name: 'currentPassword', type: 'password', attrs: { autocomplete: 'current-password', required: true } });
  const newPw = field({ label: 'New password', name: 'newPassword', type: 'password', attrs: { autocomplete: 'new-password', required: true, minlength: '8', maxlength: '72' } });
  const meter = el('div', { class: 'strength', 'aria-hidden': 'true' }, el('span'), el('span'), el('span'), el('span'));
  const meterLabel = el('div', { class: 'small muted mt-1', aria: { live: 'polite' } });
  newPw.input.addEventListener('input', () => {
    const s = passwordStrength(newPw.input.value);
    meter.dataset.score = s.score;
    meterLabel.textContent = s.label ? `Strength: ${s.label}` : '';
  });
  newPw.node.append(meter, meterLabel);
  const pwBtn = el('button', { type: 'submit', class: 'btn btn-primary', disabled: isDemo }, 'Change password');
  const pwForm = el('form', { novalidate: true }, curPw.node, newPw.node, isDemo ? el('p', { class: 'small muted', text: 'Password changes are disabled for the shared demo account.' }) : null, pwBtn);
  pwForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(pwForm);
    let bad = false;
    if (!curPw.input.value) { setFieldError(curPw.input, 'Enter your current password'); bad = true; }
    const pErr = validatePassword(newPw.input.value);
    if (pErr) { setFieldError(newPw.input, pErr); bad = true; }
    if (bad) return;
    setBusy(pwBtn, true);
    try {
      await api.put('/me/password', { currentPassword: curPw.input.value, newPassword: newPw.input.value });
      pwForm.reset();
      meter.dataset.score = 0;
      meterLabel.textContent = '';
      toast('Password changed. Other devices were signed out 🔒');
    } catch (err) {
      if (err.details?.length) applyFieldErrors(pwForm, err.details);
      toastError(err);
    } finally { setBusy(pwBtn, false); }
  });

  // ---- danger zone
  const deleteAccount = () => {
    const pw = field({ label: 'Confirm with your password', name: 'password', type: 'password', attrs: { autocomplete: 'current-password', required: true } });
    openModal({
      title: 'Delete your account?',
      body: el('div', {}, el('p', { class: 'muted', text: 'This permanently deletes your account and all transactions, budgets and goals. This cannot be undone.' }), pw.node),
      submitLabel: 'Delete forever',
      submitClass: 'btn-danger-soft',
      onSubmit: async () => {
        await api.del('/me', { password: pw.input.value });
        await logout();
        location.replace('index.html?deleted=1');
      },
    });
  };

  const installBtn = el('button', { type: 'button', class: 'btn btn-ghost', onClick: installApp }, icon('bi-download'), 'Install Flowly app');

  view.append(
    el('div', { class: 'page-head' }, el('h1', { text: 'Settings' })),
    el('div', { class: 'row g-3' },
      el('div', { class: 'col-12 col-lg-6' },
        section('profile', 'Profile', 'bi-person-circle', profileForm),
        section('appearance', 'Appearance', 'bi-palette', themeSeg),
        section('security', 'Security', 'bi-shield-lock', pwForm)),
      el('div', { class: 'col-12 col-lg-6' },
        section('categories', 'Categories', 'bi-tags',
          el('button', { type: 'button', class: 'btn btn-primary btn-sm mb-3', onClick: () => categoryForm(null, renderCats) }, icon('bi-plus-lg'), 'New category'),
          catList),
        section('app', 'App & session', 'bi-phone',
          el('div', { class: 'd-flex flex-wrap gap-2' },
            canInstall() ? installBtn : null,
            el('a', { class: 'btn btn-ghost', href: '#/recurring' }, icon('bi-arrow-repeat'), 'Recurring'),
            el('button', { type: 'button', class: 'btn btn-ghost', onClick: async () => { await logout(); location.replace('login.html?loggedout=1'); } }, icon('bi-box-arrow-right'), 'Log out'))),
        section('danger', 'Danger zone', 'bi-exclamation-triangle',
          el('p', { class: 'muted small', text: 'Delete your account and every piece of data stored with it.' }),
          el('button', { type: 'button', class: 'btn btn-danger-soft', disabled: isDemo, onClick: deleteAccount }, icon('bi-trash3'), 'Delete account'),
          isDemo ? el('p', { class: 'small muted mt-2 mb-0', text: 'Disabled for the shared demo account.' }) : null))));

  const tab = hashQuery().get('tab');
  if (tab) requestAnimationFrame(() => document.getElementById(tab)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
}
