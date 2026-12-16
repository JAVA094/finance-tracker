// Home "Recent" list: day-grouped rows with squircle category tiles, pills, relative time,
// keyboard navigation and (on touch screens) swipe-left to reveal Edit / Delete.
import { api } from '../api.js';
import { store } from '../state.js';
import { el, icon, toast, toastError, confirmDialog, prefersReducedMotion } from '../ui.js';
import { money, dayLabel, timeHint, METHODS, METHOD_PILL } from '../format.js';

const ACTIONS_W = 144; // px revealed by a swipe (two 72px buttons)
const isSystem = (tx) => Boolean(tx.debtId || tx.goalContributionId);

export function systemBadge(tx) {
  if (tx.goalContributionId) {
    return el('span', { class: 'badge-savings', title: tx.goalTitle ? `Goal: ${tx.goalTitle}` : undefined, text: tx.goalContributionType === 'withdraw' ? 'Savings · out' : 'Savings' });
  }
  if (tx.debtId) {
    const label = tx.debtDirection === 'lent' ? (tx.type === 'expense' ? 'Debt · lent' : 'Debt · repaid') : (tx.type === 'income' ? 'Debt · borrowed' : 'Debt · repaid');
    return el('span', { class: 'badge-debt', text: label });
  }
  return null;
}

function amountText(tx) {
  // Debt / savings moves are not spending: neutral colour, still signed so the balance effect is clear
  const n = Number(tx.amount) || 0;
  return money(tx.type === 'expense' ? -n : n, { sign: true });
}

/** One row. Returns the swipe wrapper (actions live behind the row). */
function row(tx, { onEdit, onDeleted }) {
  const m = METHODS[tx.method] || METHODS.card;
  const title = tx.note || tx.categoryName;
  const system = isSystem(tx);
  const amountCls = system ? 'neutral' : tx.type === 'income' ? 'income' : 'expense';
  const hint = timeHint(tx.occurredOn, tx.createdAt);

  const btn = el('button', {
    type: 'button',
    class: 'rx-row',
    dataset: { id: tx.id },
    aria: { label: `${title}, ${tx.categoryName}, ${METHOD_PILL[tx.method] || m.label}, ${amountText(tx)}, ${dayLabel(tx.occurredOn)}${system ? ', not counted as spending' : ''}. Open to edit` },
  },
  el('span', { class: 'rx-tile', vars: { '--cat': tx.categoryColor }, 'aria-hidden': 'true', text: tx.categoryEmoji }),
  el('span', { class: 'rx-main' },
    el('span', { class: 'rx-line' },
      el('span', { class: 'rx-title', text: title }),
      el('span', { class: `rx-amount ${amountCls}`, text: amountText(tx) })),
    el('span', { class: 'rx-line' },
      el('span', { class: 'rx-pills', 'aria-hidden': 'true' },
        el('span', { class: 'rx-pill cat', vars: { '--cat': tx.categoryColor } }, el('span', { class: 'dot' }), el('span', { text: tx.categoryName })),
        el('span', { class: 'rx-pill' }, icon(m.icon), el('span', { text: METHOD_PILL[tx.method] || m.label })),
        tx.isRecurring ? el('span', { class: 'rx-pill repeat' }, icon('bi-arrow-repeat'), el('span', { text: 'Repeat' })) : null,
        tx.hasReceipt ? el('span', { class: 'rx-pill icon-only', title: 'Receipt attached' }, icon('bi-paperclip')) : null,
        systemBadge(tx)),
      el('span', { class: 'rx-time', text: hint }))));

  const editBtn = el('button', { type: 'button', class: 'rx-action edit', tabindex: '-1', onClick: () => { close(); onEdit(tx); } }, icon('bi-pencil'), el('span', { text: 'Edit' }));
  const delBtn = system
    ? null // debt / savings entries are removed from their Debt or Goal, not here
    : el('button', { type: 'button', class: 'rx-action delete', tabindex: '-1', onClick: () => remove() }, icon('bi-trash3'), el('span', { text: 'Delete' }));
  const actions = el('div', { class: 'rx-actions', 'aria-hidden': 'true', inert: true }, editBtn, delBtn);
  const wrap = el('div', { class: 'rx-swipe', role: 'listitem' }, actions, btn);
  const width = delBtn ? ACTIONS_W : ACTIONS_W / 2;
  wrap.style.setProperty('--actions-w', `${width}px`);

  let open = false;
  function setOffset(x, animate = true) {
    btn.style.transition = animate ? '' : 'none';
    btn.style.transform = x ? `translateX(${x}px)` : '';
  }
  function close() {
    open = false;
    wrap.classList.remove('open');
    actions.setAttribute('aria-hidden', 'true');
    actions.inert = true;
    setOffset(0);
  }
  function openActions() {
    open = true;
    wrap.classList.add('open');
    actions.removeAttribute('aria-hidden');
    actions.inert = false;
    setOffset(-width);
    wrap.dispatchEvent(new CustomEvent('rx-open', { bubbles: true }));
  }
  wrap.closeActions = () => { if (open) close(); };

  async function remove() {
    close();
    if (!(await confirmDialog(`“${title}” (${amountText(tx)}) will be permanently deleted.`, { title: 'Delete transaction?' }))) return;
    wrap.classList.add('removing');
    try {
      await api.del(`/transactions/${tx.id}`);
      toast('Transaction deleted');
      onDeleted(tx);
    } catch (err) {
      wrap.classList.remove('removing');
      toastError(err);
    }
  }

  // ---- swipe (touch / pen only; a mouse just clicks) -----------------------------------
  let start = null;
  let swiped = false;
  btn.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    start = { x: e.clientX, y: e.clientY, base: open ? -width : 0, axis: null };
    swiped = false;
  });
  btn.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      start.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (start.axis === 'x') { btn.setPointerCapture?.(e.pointerId); wrap.classList.add('dragging'); }
    }
    if (start.axis !== 'x') return;
    swiped = true;
    const x = Math.max(-width - 24, Math.min(0, start.base + dx)); // a little rubber band past the actions
    setOffset(x, false);
  });
  const end = (e) => {
    if (!start) return;
    const wasX = start.axis === 'x';
    const dx = e.clientX - start.x;
    const base = start.base;
    start = null;
    wrap.classList.remove('dragging');
    if (!wasX) return;
    if (base + dx < -width / 2.5) openActions();
    else close();
  };
  btn.addEventListener('pointerup', end);
  btn.addEventListener('pointercancel', () => { if (start) { start = null; wrap.classList.remove('dragging'); close(); } });
  btn.addEventListener('click', (e) => {
    if (swiped) { swiped = false; e.preventDefault(); return; } // the swipe was not a tap
    if (open) { close(); return; } // tapping an open row just closes it
    onEdit(tx);
  });
  // ---- keyboard: Enter/Space open (native button), Delete asks to delete --------------
  btn.addEventListener('keydown', (e) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && delBtn) {
      e.preventDefault();
      remove();
    } else if (e.key === 'Escape' && open) {
      close();
    }
  });
  return wrap;
}

/** Groups transactions (already newest first) under "Today" / "Yesterday" / "Mon, 14 Dec". */
export function recentList(txs, { onEdit, onDeleted = () => store.emit('tx:changed', { action: 'delete' }) } = {}) {
  const list = el('div', { class: `rx-list ${prefersReducedMotion() ? '' : 'rx-animate'}`, role: 'list', aria: { label: 'Recent transactions' } });
  let lastDay = null;
  let i = 0;
  for (const tx of txs) {
    if (tx.occurredOn !== lastDay) {
      lastDay = tx.occurredOn;
      list.append(el('div', { class: 'rx-day', role: 'presentation', text: dayLabel(tx.occurredOn) }));
    }
    const r = row(tx, { onEdit, onDeleted });
    r.style.setProperty('--i', i++);
    list.append(r);
  }
  // Only one row open at a time; tapping outside closes it
  list.addEventListener('rx-open', (e) => list.querySelectorAll('.rx-swipe.open').forEach((w) => { if (w !== e.target) w.closeActions(); }));
  const outside = (e) => {
    if (!list.isConnected) {
      document.removeEventListener('pointerdown', outside, true); // Home was left: clean up
      return;
    }
    if (!e.target.closest('.rx-swipe.open')) list.querySelectorAll('.rx-swipe.open').forEach((w) => w.closeActions());
  };
  document.addEventListener('pointerdown', outside, true);
  // Arrow keys move between rows (roving through the native buttons)
  list.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = [...list.querySelectorAll('.rx-row')];
    const idx = rows.indexOf(document.activeElement);
    if (idx < 0) return;
    e.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
  });
  return list;
}

/** Skeleton matching the row layout (used while Home loads). */
export function recentSkeleton(n = 5) {
  return el('div', { class: 'd-flex flex-column gap-3 pt-2', aria: { busy: 'true', label: 'Loading recent transactions' } },
    Array.from({ length: n }, () => el('div', { class: 'd-flex align-items-center gap-3' },
      el('div', { class: 'skeleton', style: { width: '48px', height: '48px', borderRadius: '16px', flex: '0 0 48px' } }),
      el('div', { class: 'flex-grow-1' }, el('div', { class: 'skeleton line mb-2', style: { width: '55%' } }), el('div', { class: 'skeleton line', style: { width: '75%' } })),
      el('div', { class: 'skeleton line', style: { width: '64px' } }))));
}
