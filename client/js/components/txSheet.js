// Add / edit transaction bottom sheet: keypad, type toggle, emoji category chips,
// Today/Yesterday shortcuts, method, note, receipt photo. Target: log in < 5 seconds.
import { api } from '../api.js';
import { store } from '../state.js';
import { el, icon, toast, toastError, setBusy, setFieldError, clearFieldErrors, applyFieldErrors, confirmDialog, $ } from '../ui.js';
import { validateAmount, validateDate } from '../validators.js';
import { todayIso, addDaysIso, METHODS, currencyCode, money } from '../format.js';
import { chipScroller, centerChip } from './chipScroller.js';

const MAX_RECEIPT = 2 * 1024 * 1024;
let modal;
let root;
let state;
let closeCallback = null; // one-shot onClose of the current openTxSheet() call

const isMobile = () => window.matchMedia('(max-width: 767.98px)').matches;

function setChecked(group, value, { smooth = true } = {}) {
  let selected = null;
  group.querySelectorAll('[role=radio]').forEach((b) => {
    const on = b.dataset.value === String(value);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
    b.tabIndex = on ? 0 : -1;
    if (on) selected = b;
  });
  // Keep the selected chip visible in a scrollable row
  if (group.classList.contains('chip-scroller')) centerChip(group, selected, { smooth });
}

/** Arrow-key navigation inside a role=radiogroup (WAI-ARIA pattern). */
function radioKeys(group, onPick) {
  group.addEventListener('keydown', (e) => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    const items = [...group.querySelectorAll('[role=radio]')];
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const next = items[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
    next.focus();
    onPick(next.dataset.value);
  });
}

function renderCategories() {
  const wrap = $('#tx-cats', root);
  const cats = store.get('categories').filter((c) => c.type === state.type && !c.isSystem);
  if (!cats.some((c) => c.id === state.categoryId)) state.categoryId = cats[0]?.id ?? null;
  wrap.scrollLeft = 0;
  wrap.replaceChildren(
    ...cats.map((c) => el('button', { type: 'button', class: 'chip', role: 'radio', dataset: { value: c.id }, aria: { checked: String(c.id === state.categoryId) }, tabindex: c.id === state.categoryId ? '0' : '-1', onClick: () => { state.categoryId = c.id; setChecked(wrap, c.id); } },
      el('span', { class: 'emoji', 'aria-hidden': 'true', text: c.emoji }), c.name)),
    el('a', { class: 'chip', href: '#/settings?tab=categories', onClick: () => modal.hide() }, icon('bi-plus-lg'), 'New'),
  );
}

function setType(type) {
  state.type = type;
  setChecked($('#tx-type', root), type);
  $('#tx-save', root).className = `btn ${type === 'income' ? 'btn-accent' : 'btn-primary'} flex-grow-1`;
  renderCategories();
}

function setDate(iso) {
  state.occurredOn = iso;
  $('#tx-date', root).value = iso;
  const t = todayIso();
  $('#tx-date-today', root).setAttribute('aria-pressed', String(iso === t));
  $('#tx-date-yday', root).setAttribute('aria-pressed', String(iso === addDaysIso(t, -1)));
}

function keypadPress(key) {
  const input = $('#tx-amount', root);
  let v = input.value;
  if (key === 'back') v = v.slice(0, -1);
  else if (key === '.') { if (!v.includes('.')) v = (v || '0') + '.'; }
  else if (/^\d$/.test(key)) {
    const [, dec] = v.split('.');
    if (dec !== undefined && dec.length >= 2) return;
    if (v === '0') v = key;
    else if (v.replace('.', '').length < 12) v += key;
  }
  input.value = v;
  setFieldError(input, '');
  updateAmountHint();
}

function updateAmountHint() {
  const v = $('#tx-amount', root).value;
  $('#tx-amount-hint', root).textContent = v && !validateAmount(v) ? money(v) : currencyCode();
}

async function compressImage(file) {
  // Phone photos are often 4–8 MB: downscale to ≤1600px JPEG so uploads are fast and under 2 MB.
  if (file.size <= 600 * 1024 && file.type !== 'image/heic') return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
    return blob ? new File([blob], 'receipt.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

function showReceiptPreview(url, { existing = false } = {}) {
  const box = $('#tx-receipt-preview', root);
  if (!url) { box.replaceChildren(); return; }
  box.replaceChildren(el('div', { class: 'receipt-preview' },
    el('img', { src: url, alt: 'Receipt photo preview' }),
    el('button', { type: 'button', class: 'btn btn-icon btn-sm btn-danger-soft', aria: { label: 'Remove receipt' }, onClick: () => {
      if (existing) state.removeReceipt = true;
      state.receiptFile = null;
      $('#tx-receipt', root).value = '';
      showReceiptPreview(null);
    } }, icon('bi-x-lg'))));
}

async function onReceiptChosen(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    toast('Please choose a JPEG, PNG or WebP image', 'warning');
    e.target.value = '';
    return;
  }
  const small = await compressImage(file);
  if (small.size > MAX_RECEIPT) {
    toast('Image must be 2 MB or smaller', 'warning');
    e.target.value = '';
    return;
  }
  state.receiptFile = small;
  state.removeReceipt = false;
  showReceiptPreview(URL.createObjectURL(small));
}

function collect() {
  const amount = $('#tx-amount', root).value.trim().replace(',', '.');
  return {
    type: state.type,
    amount,
    categoryId: state.categoryId,
    method: state.method,
    note: $('#tx-note', root).value.trim() || null,
    occurredOn: $('#tx-date', root).value,
  };
}

async function save(e) {
  e.preventDefault();
  const form = $('#tx-form', root);
  clearFieldErrors(form);
  const data = collect();
  let bad = false;
  const amountErr = validateAmount(data.amount);
  if (amountErr) { setFieldError($('#tx-amount', root), amountErr); bad = true; }
  const dateErr = validateDate(data.occurredOn);
  if (dateErr) { setFieldError($('#tx-date', root), dateErr); bad = true; }
  if (!data.categoryId) { toast('Pick a category first', 'warning'); bad = true; }
  if (bad) { form.querySelector('[aria-invalid=true]')?.focus(); return; }

  const btn = $('#tx-save', root);
  setBusy(btn, true);
  try {
    const saved = state.id ? await api.put(`/transactions/${state.id}`, data) : await api.post('/transactions', data);
    if (state.receiptFile) {
      const fd = new FormData();
      fd.append('receipt', state.receiptFile);
      try { await api.put(`/transactions/${saved.id}/receipt`, fd); saved.hasReceipt = true; } catch (err) { toastError(err, 'Receipt upload failed'); }
    } else if (state.removeReceipt && state.id) {
      await api.del(`/transactions/${state.id}/receipt`).catch(() => {});
      saved.hasReceipt = false;
    }
    modal.hide();
    toast(state.id ? 'Transaction updated' : data.type === 'income' ? 'Income added 💸' : 'Expense logged ✨');
    store.emit('tx:changed', { action: state.id ? 'update' : 'create', tx: saved });
  } catch (err) {
    if (err.details?.length) applyFieldErrors(form, err.details.map((d) => ({ ...d, field: { categoryId: 'categoryId' }[d.field] || d.field })));
    toastError(err);
  } finally {
    setBusy(btn, false);
  }
}

async function remove() {
  const id = state.id;
  if (!(await confirmDialog('This transaction will be permanently deleted.', { title: 'Delete transaction?' }))) return;
  modal.hide();
  store.emit('tx:changed', { action: 'delete-optimistic', id });
  try {
    await api.del(`/transactions/${id}`);
    toast('Transaction deleted');
    store.emit('tx:changed', { action: 'delete', id });
  } catch (err) {
    toastError(err);
    store.emit('tx:changed', { action: 'rollback', id });
  }
}

function build() {
  const methods = Object.entries(METHODS);
  root = el('div', { class: 'modal sheet fade', id: 'tx-sheet', tabindex: '-1', role: 'dialog', aria: { modal: 'true', labelledby: 'tx-title' } },
    el('div', { class: 'modal-dialog modal-dialog-centered' },
      el('div', { class: 'modal-content' },
        el('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
        el('form', { id: 'tx-form', novalidate: true, onSubmit: save },
          el('div', { class: 'modal-header' },
            el('h2', { class: 'modal-title h4', id: 'tx-title', text: 'Add transaction' }),
            el('button', { type: 'button', class: 'btn-close', 'data-bs-dismiss': 'modal', aria: { label: 'Close' } })),
          el('div', { class: 'modal-body' },
            el('div', { class: 'segmented type-toggle mb-3', id: 'tx-type', role: 'radiogroup', aria: { label: 'Transaction type' } },
              el('button', { type: 'button', role: 'radio', dataset: { value: 'expense' }, onClick: () => setType('expense') }, '↗ Expense'),
              el('button', { type: 'button', role: 'radio', dataset: { value: 'income' }, onClick: () => setType('income') }, '↙ Income')),
            el('div', { class: 'amount-wrap' },
              el('label', { for: 'tx-amount', class: 'visually-hidden', text: 'Amount' }),
              el('input', { id: 'tx-amount', name: 'amount', class: 'amount-display', inputmode: 'decimal', autocomplete: 'off', placeholder: '0', maxlength: '13', dataset: { label: 'Amount' },
                onInput: (e) => { e.target.value = e.target.value.replace(',', '.').replace(/[^\d.]/g, ''); setFieldError(e.target, ''); updateAmountHint(); } })),
            el('div', { class: 'amount-currency num', id: 'tx-amount-hint', aria: { live: 'polite' } }),
            el('div', { class: 'keypad d-md-none', id: 'tx-keypad', 'aria-hidden': 'true' },
              ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'].map((k) =>
                el('button', { type: 'button', tabindex: '-1', dataset: { key: k }, onClick: () => keypadPress(k) }, k === 'back' ? icon('bi-backspace') : k))),
            el('div', { class: 'form-label mt-3', id: 'tx-cats-label', text: 'Category' }),
            el('div', { class: 'chip-scroller mb-3', id: 'tx-cats', role: 'radiogroup', aria: { labelledby: 'tx-cats-label' } }),
            el('div', { class: 'form-label', text: 'Date' }),
            el('div', { class: 'd-flex gap-2 align-items-center mb-1 flex-wrap' },
              el('button', { type: 'button', class: 'chip', id: 'tx-date-today', onClick: () => setDate(todayIso()) }, 'Today'),
              el('button', { type: 'button', class: 'chip', id: 'tx-date-yday', onClick: () => setDate(addDaysIso(todayIso(), -1)) }, 'Yesterday'),
              el('label', { for: 'tx-date', class: 'visually-hidden', text: 'Pick a date' }),
              el('input', { type: 'date', id: 'tx-date', name: 'occurredOn', class: 'form-control w-auto flex-grow-1', dataset: { label: 'Date' }, onChange: (e) => setDate(e.target.value) })),
            el('div', { class: 'form-label mt-3', id: 'tx-method-label', text: 'Paid with' }),
            el('div', { class: 'segmented mb-3', id: 'tx-method', role: 'radiogroup', aria: { labelledby: 'tx-method-label' } },
              methods.map(([value, m]) => el('button', { type: 'button', role: 'radio', dataset: { value }, title: m.label, onClick: () => { state.method = value; setChecked($('#tx-method', root), value); } },
                el('span', { 'aria-hidden': 'true', text: m.emoji }), el('span', { class: 'd-none d-sm-inline ms-1', text: m.label }), el('span', { class: 'visually-hidden d-sm-none', text: m.label })))),
            el('label', { for: 'tx-note', class: 'form-label', text: 'Note (optional)' }),
            el('input', { id: 'tx-note', name: 'note', class: 'form-control mb-1', maxlength: '200', placeholder: 'e.g. Lunch with friends', autocomplete: 'off', dataset: { label: 'Note' },
              onInput: (e) => { $('#tx-note-count', root).textContent = `${e.target.value.length}/200`; } }),
            el('div', { class: 'd-flex justify-content-between align-items-center mb-3' },
              el('label', { for: 'tx-receipt', class: 'btn btn-ghost btn-sm mt-2' }, icon('bi-camera'), 'Receipt photo'),
              el('small', { class: 'muted num', id: 'tx-note-count', text: '0/200' })),
            el('input', { type: 'file', id: 'tx-receipt', class: 'visually-hidden', accept: 'image/jpeg,image/png,image/webp', onChange: onReceiptChosen }),
            el('div', { id: 'tx-receipt-preview', class: 'mb-2' })),
          el('div', { class: 'modal-footer d-flex gap-2' },
            el('button', { type: 'button', class: 'btn btn-danger-soft d-none', id: 'tx-delete', onClick: remove }, icon('bi-trash3'), el('span', { class: 'visually-hidden', text: 'Delete' })),
            el('button', { type: 'submit', class: 'btn btn-primary flex-grow-1', id: 'tx-save' }, icon('bi-check2'), 'Save'))))));
  document.body.append(root);
  modal = new window.bootstrap.Modal(root);
  radioKeys($('#tx-type', root), setType);
  radioKeys($('#tx-cats', root), (v) => { state.categoryId = Number(v); setChecked($('#tx-cats', root), v); });
  radioKeys($('#tx-method', root), (v) => { state.method = v; setChecked($('#tx-method', root), v); });
  chipScroller($('#tx-cats', root));
  root.addEventListener('shown.bs.modal', () => {
    // The selected category must be visible as soon as the sheet opens (row has its real width now)
    centerChip($('#tx-cats', root), $('#tx-cats [aria-checked=true]', root), { smooth: false });
    if (!isMobile()) $('#tx-amount', root).focus();
  });
  root.addEventListener('hidden.bs.modal', () => {
    const img = $('#tx-receipt-preview img', root);
    if (img?.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    const cb = closeCallback;
    closeCallback = null;
    cb?.();
  });
  // Physical keyboard works with the keypad too (desktop)
  root.addEventListener('keydown', (e) => {
    if (!isMobile() || e.target.tagName === 'INPUT') return;
    if (/^[\d.]$/.test(e.key)) keypadPress(e.key);
    if (e.key === 'Backspace') keypadPress('back');
  });
}

/**
 * Opens the sheet: openTxSheet() to add, openTxSheet(tx) to edit, openTxSheet({ type: 'income' }) or
 * openTxSheet({ occurredOn: '2026-12-03' }) for a preset. Optional onClose runs once after the sheet is hidden.
 */
export async function openTxSheet(tx = null, { onClose } = {}) {
  // Debt-linked transactions are managed from the Debts tab (keeps debt and balance in sync)
  if (tx?.goalContributionId) {
    toast('This is a savings-goal entry — opening the goal', 'info');
    location.hash = `#/goals?goal=${tx.goalId}`;
    return;
  }
  if (tx?.debtId) {
    toast('This transaction belongs to a debt — opening it in Debts', 'info');
    location.hash = `#/debts?open=${tx.debtId}`;
    return;
  }
  if (!root) build();
  closeCallback = onClose || null;
  const editing = Boolean(tx?.id);
  state = {
    id: editing ? tx.id : null,
    type: tx?.type || 'expense',
    categoryId: tx?.categoryId || null,
    method: tx?.method || 'card',
    receiptFile: null,
    removeReceipt: false,
  };
  clearFieldErrors($('#tx-form', root));
  $('#tx-title', root).textContent = editing ? 'Edit transaction' : 'Add transaction';
  $('#tx-delete', root).classList.toggle('d-none', !editing);
  const amount = $('#tx-amount', root);
  amount.value = editing ? String(tx.amount) : '';
  // On phones the custom keypad replaces the OS keyboard for the amount.
  amount.setAttribute('inputmode', isMobile() ? 'none' : 'decimal');
  $('#tx-note', root).value = tx?.note || '';
  $('#tx-note-count', root).textContent = `${(tx?.note || '').length}/200`;
  $('#tx-receipt', root).value = '';
  setType(state.type);
  setChecked($('#tx-method', root), state.method);
  setDate(tx?.occurredOn || todayIso());
  updateAmountHint();
  showReceiptPreview(null);
  modal.show();
  if (editing && tx.hasReceipt) {
    try {
      const blob = await (await import('../api.js')).api.blob(`/transactions/${tx.id}/receipt`);
      showReceiptPreview(URL.createObjectURL(blob), { existing: true });
    } catch { /* ignore */ }
  }
}
