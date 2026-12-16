// DOM helpers. User data is ALWAYS inserted with textContent (never innerHTML) — XSS defence.
import { money, signedTx, dayLabel, METHODS } from './format.js';

/**
 * el('div', { class: 'x', text: 'hi', onClick: fn, aria: { label: '…' }, dataset: {...} }, ...children)
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k === 'aria') for (const [a, av] of Object.entries(v)) node.setAttribute(`aria-${a}`, av);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'vars') for (const [a, av] of Object.entries(v)) node.style.setProperty(a, av);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export const icon = (name, extra = '') => el('i', { class: `bi ${name} ${extra}`.trim(), 'aria-hidden': 'true' });
export const clear = (node) => { node.replaceChildren(); return node; };
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function debounce(fn, ms = 300) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- toasts ------------------------------------------------------------
let stack;
export function toast(message, type = 'success', { action, onAction, duration = 3500 } = {}) {
  if (!stack) {
    stack = el('div', { class: 'toast-stack', role: 'status', aria: { live: 'polite', atomic: 'false' } });
    document.body.append(stack);
  }
  const icons = { success: 'bi-check-circle-fill', error: 'bi-exclamation-octagon-fill', warning: 'bi-exclamation-triangle-fill', info: 'bi-info-circle-fill' };
  const node = el('div', { class: `toast-pop ${type}` }, icon(icons[type] || icons.info), el('span', { text: message }));
  const close = () => {
    node.classList.add('leaving');
    setTimeout(() => node.remove(), 220);
  };
  if (action) {
    node.append(el('button', { class: 'toast-action', type: 'button', text: action, onClick: () => { onAction?.(); close(); } }));
  }
  stack.append(node);
  setTimeout(close, duration);
  return close;
}

/** Shows an API/validation error as a toast with a friendly message. */
export function toastError(err, fallback = 'Something went wrong') {
  if (err?.notified) return; // network/timeout errors were already shown by api.js
  toast(err?.message || fallback, 'error', { duration: 5000 });
}

// ---------- modals --------------------------------------------------------------
/**
 * Generic modal (bottom sheet on mobile). Returns { modal, close }.
 * onSubmit(form) may throw an ApiError with details → shown inline.
 */
export function openModal({ title, body, submitLabel = 'Save', submitClass = 'btn-primary', onSubmit, onClose, footer = true, size = '' }) {
  const titleId = `m-${Math.random().toString(36).slice(2)}`;
  const form = el('form', { novalidate: true });
  const errorBox = el('div', { class: 'alert-soft error mb-3 d-none', role: 'alert' });
  const submitBtn = el('button', { type: 'submit', class: `btn ${submitClass} flex-grow-1` }, submitLabel);
  const root = el(
    'div',
    { class: 'modal sheet fade', tabindex: '-1', aria: { labelledby: titleId, modal: 'true' }, role: 'dialog' },
    el(
      'div',
      { class: `modal-dialog modal-dialog-centered ${size}` },
      el(
        'div',
        { class: 'modal-content' },
        el('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
        form,
      ),
    ),
  );
  form.append(
    el('div', { class: 'modal-header' }, el('h2', { class: 'modal-title h4', id: titleId, text: title }), el('button', { type: 'button', class: 'btn-close', 'data-bs-dismiss': 'modal', aria: { label: 'Close' } })),
    el('div', { class: 'modal-body' }, errorBox, body),
    // (DOM append() would print a literal "null", so the optional footer is filtered out)
    ...[footer ? el('div', { class: 'modal-footer d-flex gap-2' }, el('button', { type: 'button', class: 'btn btn-ghost', 'data-bs-dismiss': 'modal', text: 'Cancel' }), submitBtn) : null].filter(Boolean),
  );
  document.body.append(root);
  const modal = new window.bootstrap.Modal(root);
  root.addEventListener('hidden.bs.modal', () => {
    onClose?.();
    modal.dispose();
    root.remove();
  });
  root.addEventListener('shown.bs.modal', () => {
    const first = root.querySelector('input:not([type=hidden]):not([disabled]), select, textarea, button.chip');
    first?.focus();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!onSubmit) return modal.hide();
    errorBox.classList.add('d-none');
    clearFieldErrors(form);
    setBusy(submitBtn, true);
    try {
      const keepOpen = await onSubmit(form);
      if (keepOpen !== true) modal.hide();
    } catch (err) {
      if (err?.details?.length) applyFieldErrors(form, err.details);
      errorBox.textContent = err?.message || 'Something went wrong';
      errorBox.classList.remove('d-none');
    } finally {
      setBusy(submitBtn, false);
    }
  });
  modal.show();
  return { modal, root, form, close: () => modal.hide() };
}

/**
 * Bootstrap 5 does not support stacked modals (their focus traps fight), so a confirmation
 * asked from inside an open modal first closes it, waits until it is gone, then asks.
 */
export async function confirmFromModal(modal, message, opts) {
  if (modal?.root?.isConnected) {
    const hidden = new Promise((r) => modal.root.addEventListener('hidden.bs.modal', r, { once: true }));
    modal.close();
    await hidden;
  }
  return confirmDialog(message, opts);
}

export function confirmDialog(message, { title = 'Are you sure?', confirmLabel = 'Delete', danger = true } = {}) {
  return new Promise((resolve) => {
    let ok = false;
    openModal({
      title,
      body: el('p', { class: 'mb-0 muted', text: message }),
      submitLabel: confirmLabel,
      submitClass: danger ? 'btn-danger-soft' : 'btn-primary',
      onSubmit: () => { ok = true; },
      onClose: () => resolve(ok),
    });
  });
}

// ---------- forms ---------------------------------------------------------------
export function setBusy(btn, busy, label) {
  if (!btn) return;
  if (busy) {
    btn.dataset.label = btn.innerHTML;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.replaceChildren(el('span', { class: 'spinner-border spinner-border-sm', 'aria-hidden': 'true' }), el('span', { text: label || 'Saving…' }));
  } else {
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    if (btn.dataset.label !== undefined) btn.innerHTML = btn.dataset.label; // restores our own static markup
  }
}

export function setFieldError(input, message) {
  if (!input) return;
  const id = `${input.id || input.name}-error`;
  let msg = document.getElementById(id);
  if (!msg) {
    msg = el('div', { class: 'field-error mt-1', id, aria: { live: 'polite' } });
    (input.closest('.pw-wrap, .amount-wrap, .input-icon') || input).after(msg);
  }
  msg.textContent = message || '';
  input.classList.toggle('is-invalid', Boolean(message));
  input.closest('.amount-wrap')?.classList.toggle('is-invalid', Boolean(message));
  if (message) {
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', id);
  } else {
    input.removeAttribute('aria-invalid');
  }
}

export function clearFieldErrors(form) {
  $$('[aria-invalid="true"]', form).forEach((i) => setFieldError(i, ''));
}

/** Maps server { field, issue } details onto inputs with matching name. */
export function applyFieldErrors(form, details) {
  for (const d of details) {
    const input = form.querySelector(`[name="${CSS.escape(d.field)}"]`);
    if (input) setFieldError(input, `${input.dataset.label || 'This field'} ${d.issue}`);
  }
}

export function field({ label, name, type = 'text', value = '', attrs = {}, hint }) {
  const id = `f-${name}-${Math.random().toString(36).slice(2, 7)}`;
  const input = type === 'select'
    ? el('select', { class: 'form-select', id, name, ...attrs })
    : type === 'textarea'
      ? el('textarea', { class: 'form-control', id, name, rows: 2, ...attrs })
      : el('input', { class: 'form-control', id, name, type, ...attrs });
  if (type !== 'select') input.value = value ?? '';
  input.dataset.label = label;
  return {
    input,
    node: el('div', { class: 'mb-3' }, el('label', { class: 'form-label', for: id, text: label }), input, hint ? el('div', { class: 'form-text muted small', text: hint }) : null),
  };
}

// ---------- reusable visuals --------------------------------------------------------
export function skeletonGrid(spec = [['col-12 col-lg-8', 190], ['col-12 col-md-6 col-lg-4', 190], ['col-12 col-md-6 col-lg-4', 240], ['col-12 col-md-6 col-lg-4', 240], ['col-12 col-lg-4', 240]]) {
  return el('div', { class: 'row g-3', aria: { busy: 'true', label: 'Loading' } }, spec.map(([cls, h]) => el('div', { class: cls }, el('div', { class: 'skeleton', style: { height: `${h}px` } }))));
}

export function skeletonList(n = 6) {
  return el('div', { class: 'd-flex flex-column gap-3 p-2', aria: { busy: 'true', label: 'Loading' } }, Array.from({ length: n }, () =>
    el('div', { class: 'd-flex align-items-center gap-3' }, el('div', { class: 'skeleton', style: { width: '44px', height: '44px', borderRadius: '14px' } }), el('div', { class: 'flex-grow-1' }, el('div', { class: 'skeleton line mb-2', style: { width: '55%' } }), el('div', { class: 'skeleton line', style: { width: '30%' } })))));
}

export function emptyState(emoji, title, text, action) {
  return el('div', { class: 'empty fade-in' }, el('span', { class: 'emoji', 'aria-hidden': 'true', text: emoji }), el('h3', { text: title }), el('p', { class: 'mb-3', text }), action || null);
}

/** Animated count-up for money values (respects reduced motion). */
export function countUp(node, to, format = money, ms = 900) {
  const target = Number(to) || 0;
  if (prefersReducedMotion()) { node.textContent = format(target); return; }
  const start = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - start) / ms);
    const eased = 1 - (1 - p) ** 3;
    node.textContent = format(Math.round(target * eased * 100) / 100);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** SVG progress ring. */
export function ring(percent, { size = 120, stroke = 12, gradient = true, color, label, sub } = {}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, Number(percent) || 0));
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('aria-hidden', 'true');
  const gid = `g${Math.random().toString(36).slice(2)}`;
  if (gradient) {
    const defs = document.createElementNS(NS, 'defs');
    const lg = document.createElementNS(NS, 'linearGradient');
    lg.setAttribute('id', gid);
    lg.setAttribute('x1', '0'); lg.setAttribute('y1', '0'); lg.setAttribute('x2', '1'); lg.setAttribute('y2', '1');
    [['0%', '#7C5CFF'], ['100%', '#FF5CAD']].forEach(([o, col]) => {
      const s = document.createElementNS(NS, 'stop');
      s.setAttribute('offset', o); s.setAttribute('stop-color', col); lg.append(s);
    });
    defs.append(lg); svg.append(defs);
  }
  const mk = (cls) => {
    const ci = document.createElementNS(NS, 'circle');
    ci.setAttribute('cx', size / 2); ci.setAttribute('cy', size / 2); ci.setAttribute('r', r);
    ci.setAttribute('fill', 'none'); ci.setAttribute('stroke-width', stroke); ci.setAttribute('class', cls);
    return ci;
  };
  const track = mk('ring-track');
  const value = mk('ring-value');
  value.setAttribute('stroke', color || (gradient ? `url(#${gid})` : 'var(--primary)'));
  value.setAttribute('stroke-dasharray', c);
  value.setAttribute('stroke-dashoffset', c);
  svg.append(track, value);
  requestAnimationFrame(() => requestAnimationFrame(() => value.setAttribute('stroke-dashoffset', c * (1 - pct / 100))));
  return el('div', { class: 'ring', role: 'img', aria: { label: `${Math.round(pct)}% ${sub || ''}`.trim() } }, svg,
    el('div', { class: 'ring-label' }, el('div', {}, el('div', { style: { fontSize: `${size / 5.2}px` }, text: label ?? `${Math.round(Number(percent) || 0)}%` }), sub ? el('div', { class: 'muted', style: { fontSize: '11px', fontFamily: 'var(--font-body)', fontWeight: 600 }, text: sub }) : null)));
}

/** One transaction row (button → opens the edit sheet). */
export function txRow(tx, onClick) {
  const m = METHODS[tx.method] || METHODS.card;
  const title = tx.note || tx.categoryName;
  return el('button', { type: 'button', class: 'tx-item', dataset: { id: tx.id }, onClick: () => onClick?.(tx), aria: { label: `${title}, ${tx.categoryName}, ${signedTx(tx)}, ${dayLabel(tx.occurredOn)}. Edit` } },
    el('span', { class: 'tx-emoji', vars: { '--cat': tx.categoryColor }, 'aria-hidden': 'true', text: tx.categoryEmoji }),
    el('span', { class: 'tx-main' },
      el('span', { class: 'tx-title d-block', text: title }),
      el('span', { class: 'tx-sub' },
        el('span', { text: tx.note ? tx.categoryName : dayLabel(tx.occurredOn) }),
        el('span', { 'aria-hidden': 'true', text: '·' }),
        icon(m.icon), el('span', { class: 'visually-hidden', text: m.label }),
        tx.isRecurring ? icon('bi-arrow-repeat') : null,
        tx.hasReceipt ? icon('bi-paperclip') : null,
        tx.goalContributionId ? el('span', { class: 'badge-savings', title: tx.goalTitle ? `Goal: ${tx.goalTitle}` : undefined, text: tx.goalContributionType === 'withdraw' ? 'Savings · out' : 'Savings' }) : null,
        tx.debtId ? el('span', { class: 'badge-debt', text: tx.debtDirection === 'lent' ? (tx.type === 'expense' ? 'Debt · lent' : 'Debt · repaid') : (tx.type === 'income' ? 'Debt · borrowed' : 'Debt · repaid') }) : null)),
    el('span', { class: `tx-amount ${tx.type === 'income' ? 'text-income' : ''}`, text: signedTx(tx) }));
}

export { money };
