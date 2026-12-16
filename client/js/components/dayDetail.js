// Day detail for the Spending calendar: one day's spending, ranked from the most to the least
// expensive (rank + share come from the server), a category breakdown and the day's debt /
// savings moves (listed, never counted). Modal on desktop, bottom sheet on phones.
import { api } from '../api.js';
import { store } from '../state.js';
import { el, icon, openModal, emptyState, skeletonList } from '../ui.js';
import { money, todayIso, addDaysIso, METHODS, METHOD_PILL } from '../format.js';
import { openTxSheet } from './txSheet.js';
import { systemBadge } from './recentList.js';

const userTimeZone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
};
const parse = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const longDate = (iso) => parse(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(iso.slice(0, 4) === todayIso().slice(0, 4) ? {} : { year: 'numeric' }) });
const monthName = (iso) => parse(iso).toLocaleDateString('en-GB', { month: 'long' });

function skeleton() {
  return el('div', { aria: { busy: 'true', label: 'Loading the day' } },
    el('div', { class: 'skeleton mb-3', style: { height: '96px', borderRadius: '18px' } }),
    skeletonList(4));
}

function summary(d) {
  const diff = d.diffPercent;
  let cmp = null;
  if (d.totalSpent > 0 && diff !== null) {
    cmp = Math.abs(diff) < 1
      ? el('span', { class: 'day-cmp neutral' }, icon('bi-dash-circle'), ' About your average')
      : diff > 0
        ? el('span', { class: 'day-cmp above' }, icon('bi-arrow-up-right'), ` +${diff}% above your average`)
        : el('span', { class: 'day-cmp below' }, icon('bi-arrow-down-right'), ` −${Math.abs(diff)}% below average`);
  }
  return el('div', { class: 'day-summary' },
    el('div', { class: 'd-flex align-items-end justify-content-between flex-wrap gap-2' },
      el('div', {},
        el('div', { class: 'muted small fw-semibold', text: 'Spent this day' }),
        el('div', { class: 'day-total num', text: money(d.totalSpent) })),
      el('div', { class: 'text-end small' },
        el('div', { class: 'fw-semibold', text: `${d.count} transaction${d.count === 1 ? '' : 's'}` }),
        d.totalIncome > 0 ? el('div', { class: 'text-income fw-semibold num' }, icon('bi-arrow-down-left'), ` ${money(d.totalIncome, { sign: true })} income`) : null)),
    el('div', { class: 'd-flex flex-wrap align-items-center gap-2 mt-2' },
      cmp,
      d.monthlyDailyAverage > 0 ? el('span', { class: 'muted small', text: `Daily average in ${monthName(d.date)}: ${money(Math.round(d.monthlyDailyAverage))}` }) : null));
}

/** Violet for the most expensive row → lime for the cheapest. */
const barColor = (rank, n) => {
  const t = n > 1 ? (rank - 1) / (n - 1) : 0;
  return `color-mix(in oklab, var(--primary) ${Math.round((1 - t) * 100)}%, var(--accent))`;
};

function ranking(d, onEdit) {
  const n = d.expenses.length;
  const max = d.expenses[0]?.amount || 0;
  const list = el('ol', { class: 'day-rank', aria: { label: 'Expenses from the most to the least expensive' } }, d.expenses.map((e) => {
    const m = METHODS[e.method] || METHODS.card;
    const tag = n > 1 && e.rank === 1 ? el('span', { class: 'rank-tag top', text: 'Biggest expense' })
      : n > 1 && e.rank === n ? el('span', { class: 'rank-tag low', text: 'Smallest' }) : null;
    const bar = el('span', { class: 'day-bar-fill', style: { background: barColor(e.rank, n) }, dataset: { w: String(max ? (e.amount / max) * 100 : 0) } });
    return el('li', {},
      el('button', {
        type: 'button', class: 'day-row', dataset: { id: e.id },
        onClick: () => onEdit(e),
        aria: { label: `#${e.rank}: ${e.title}, ${e.category.name}, ${METHOD_PILL[e.method] || m.label}, ${money(e.amount)}, ${e.sharePercent}% of the day${e.time ? `, at ${e.time}` : ''}. Edit` },
      },
      el('span', { class: 'day-rank-no', 'aria-hidden': 'true', text: `#${e.rank}` }),
      el('span', { class: 'rx-tile sm', vars: { '--cat': e.category.color }, 'aria-hidden': 'true', text: e.category.emoji }),
      el('span', { class: 'rx-main' },
        el('span', { class: 'rx-line' }, el('span', { class: 'rx-title', text: e.title }), el('span', { class: 'rx-amount expense', text: money(e.amount) })),
        el('span', { class: 'rx-line' },
          el('span', { class: 'rx-pills', 'aria-hidden': 'true' },
            el('span', { class: 'rx-pill cat', vars: { '--cat': e.category.color } }, el('span', { class: 'dot' }), el('span', { text: e.category.name })),
            el('span', { class: 'rx-pill' }, icon(m.icon), el('span', { text: METHOD_PILL[e.method] || m.label })),
            e.time ? el('span', { class: 'rx-pill' }, icon('bi-clock'), el('span', { text: e.time })) : null),
          el('span', { class: 'rx-time', 'aria-hidden': 'true', text: `${e.sharePercent}%` })),
        el('span', { class: 'day-bar-line', 'aria-hidden': 'true' }, tag, el('span', { class: 'day-bar' }, bar)))));
  }));
  // bars grow in (CSS transition; reduced motion makes it instant)
  requestAnimationFrame(() => requestAnimationFrame(() => list.querySelectorAll('.day-bar-fill').forEach((b) => { b.style.width = `${b.dataset.w}%`; })));
  return el('section', { class: 'day-block', aria: { labelledby: 'day-rank-h' } },
    el('h3', { class: 'day-h', id: 'day-rank-h' }, icon('bi-sort-down'), 'What I spent on'), list);
}

function categoryBreakdown(d) {
  return el('section', { class: 'day-block', aria: { labelledby: 'day-cat-h' } },
    el('h3', { class: 'day-h', id: 'day-cat-h' }, icon('bi-pie-chart'), 'By category'),
    el('div', { class: 'day-stack', role: 'img', aria: { label: d.categories.map((c) => `${c.name} ${money(c.amount)} (${c.sharePercent}%)`).join(', ') } },
      d.categories.map((c) => el('span', { style: { width: `${c.sharePercent}%`, background: c.color }, title: `${c.name}: ${money(c.amount)}` }))),
    el('ul', { class: 'legend mt-2' }, d.categories.map((c) => el('li', {},
      el('span', { class: 'sw', style: { background: c.color } }),
      el('span', { class: 'text-truncate', text: `${c.emoji} ${c.name}` }),
      el('span', { class: 'val', text: `${money(c.amount)} · ${c.sharePercent}%` })))));
}

function systemSection(d, onOpen) {
  return el('section', { class: 'day-block', aria: { labelledby: 'day-sys-h' } },
    el('h3', { class: 'day-h', id: 'day-sys-h' }, icon('bi-arrow-left-right'), 'Debts and savings'),
    el('p', { class: 'muted small mb-2', text: 'Money moved, not spent. Not included in the total.' }),
    el('ul', { class: 'list-unstyled d-flex flex-column gap-1 mb-0' }, d.systemTransactions.map((t) => el('li', {},
      el('button', { type: 'button', class: 'day-row sys', onClick: () => onOpen(t), aria: { label: `${t.title}, ${t.kind === 'debt' ? 'debt' : 'savings'}, ${money(t.amount)}, not counted. Open` } },
        el('span', { class: 'rx-tile sm', vars: { '--cat': t.category.color }, 'aria-hidden': 'true', text: t.category.emoji }),
        el('span', { class: 'rx-main' },
          el('span', { class: 'rx-line' }, el('span', { class: 'rx-title', text: t.title }), el('span', { class: 'rx-amount neutral', text: money(t.type === 'expense' ? -t.amount : t.amount, { sign: true }) })),
          el('span', { class: 'rx-line' }, el('span', { class: 'rx-pills', 'aria-hidden': 'true' }, systemBadge(t), t.time ? el('span', { class: 'rx-pill' }, icon('bi-clock'), el('span', { text: t.time })) : null), el('span', { class: 'rx-time', text: 'not counted' }))))))));
}

/**
 * Opens the day view. Options:
 *  onDateChange(date) — the user moved to another day (keep the calendar selection in sync)
 *  onClosed({ byUser }) — the view closed (byUser = false when it closed to open the edit sheet)
 */
export function openDayDetail(date, { onDateChange, onClosed } = {}) {
  let current = date;
  let seq = 0;
  let closingForSheet = false;
  const today = todayIso();
  const content = el('div', { class: 'day-content', aria: { live: 'polite' } });
  const prevBtn = el('button', { type: 'button', class: 'btn btn-ghost btn-icon', aria: { label: 'Previous day' }, onClick: () => go(-1) }, icon('bi-chevron-left'));
  const nextBtn = el('button', { type: 'button', class: 'btn btn-ghost btn-icon', aria: { label: 'Next day' }, onClick: () => go(1) }, icon('bi-chevron-right'));
  const dayLabel = el('span', { class: 'day-nav-label', aria: { live: 'polite' } });
  const body = el('div', {}, el('div', { class: 'day-nav' }, prevBtn, dayLabel, nextBtn), content);

  const m = openModal({
    title: longDate(current),
    body,
    footer: false,
    onClose: () => { off(); onClosed?.({ byUser: !closingForSheet, date: current }); },
  });
  m.root.classList.add('day-modal');
  const titleEl = m.root.querySelector('.modal-title');
  // ← / → browse days while the view is open (not while typing)
  m.root.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea, select')) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    if (e.key === 'ArrowRight' && !nextBtn.disabled) { e.preventDefault(); go(1); }
  });

  /** Close this view, then open the add/edit sheet; come back to the same day afterwards. */
  function openSheet(tx) {
    const back = current;
    closingForSheet = true;
    m.root.addEventListener('hidden.bs.modal', () => {
      openTxSheet(tx, { onClose: () => { if (!location.hash.startsWith('#/reports')) return; openDayDetail(back, { onDateChange, onClosed }); } });
    }, { once: true });
    m.close();
  }

  async function editExpense(e) {
    let tx;
    try {
      tx = await api.get(`/transactions/${e.id}`); // full row (receipt flag, category id…)
    } catch {
      tx = { id: e.id, type: 'expense', amount: e.amount, categoryId: e.category.id, method: e.method, note: e.note, occurredOn: current };
    }
    openSheet(tx);
  }

  function openSystem(t) {
    closingForSheet = true;
    m.close();
    openTxSheet({ ...t, occurredOn: current }); // redirects to the goal / debt that owns it
  }

  function go(n) {
    const target = addDaysIso(current, n);
    if (target > today) return;
    current = target;
    onDateChange?.(current);
    load();
  }

  async function load() {
    const my = ++seq;
    titleEl.textContent = longDate(current);
    dayLabel.textContent = current === today ? 'Today' : current === addDaysIso(today, -1) ? 'Yesterday' : '';
    nextBtn.disabled = current >= today;
    content.replaceChildren(skeleton());
    let d;
    try {
      d = await api.get('/reports/day', { date: current, today, tz: userTimeZone() });
    } catch (err) {
      if (my !== seq) return;
      content.replaceChildren(emptyState('😵', 'Couldn’t load this day', err.message, el('button', { type: 'button', class: 'btn btn-primary', onClick: load }, icon('bi-arrow-clockwise'), 'Retry')));
      return;
    }
    if (my !== seq || !m.root.isConnected) return; // a newer day was picked meanwhile
    const addBtn = el('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => openSheet({ type: 'expense', occurredOn: current }) }, icon('bi-plus-lg'), 'Add expense');
    content.replaceChildren(...[
      summary(d),
      d.count
        ? [ranking(d, editExpense), categoryBreakdown(d)]
        : el('div', { class: 'day-block' }, emptyState('🌿', 'No spending this day', d.totalIncome > 0 || d.systemTransactions.length ? 'Nothing was spent — only the moves below.' : 'A no-spend day. Nice!', addBtn)),
      d.systemTransactions.length ? systemSection(d, openSystem) : null,
      d.count ? el('div', { class: 'text-center mt-3' }, el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => openSheet({ type: 'expense', occurredOn: current }) }, icon('bi-plus-lg'), 'Add expense for this day')) : null,
    ].flat().filter(Boolean));
  }

  // A save / delete finishing while this view is open (e.g. the DELETE request completes after
  // the edit sheet already closed) refreshes the day so it never shows stale numbers.
  const off = store.on('tx:changed', (e) => { if (['create', 'update', 'delete'].includes(e.action)) load(); });
  load();
  return { close: () => m.close(), get date() { return current; } };
}
