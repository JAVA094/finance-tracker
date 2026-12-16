// Detail views opened from the clickable dashboard cards (modal on desktop, bottom sheet on mobile).
//   openBudgetDetail()   — totals, run-rate insights, per-category progress
//   openSpendingDetail() — month picker, big donut, top 3, full list, drill-down per category
import { api } from '../api.js';
import { el, icon, openModal, ring, skeletonList, emptyState, txRow } from '../ui.js';
import { money, monthLabel, todayIso, currentMonth, shiftMonth, currencyCode } from '../format.js';
import { donut, destroyWithin } from '../charts.js';
import { monthPicker } from './monthPicker.js';
import { openTxSheet } from './txSheet.js';

/** Computed insight amounts: whole so‘m for UZS, cents for USD/EUR. mode 'floor' for "safe" limits. */
const wholeOrCents = (n, mode = 'round') =>
  currencyCode() === 'UZS' ? Math[mode](Number(n)) : Math[mode](Number(n) * 100) / 100;

const STATUS_TEXT = { ok: 'On track', warning: 'Almost there', over: 'Over budget' };
const STATUS_COLOR = { ok: 'var(--income)', warning: 'var(--warning)', over: 'var(--expense)' };

const tile = (label, iconName, value, hint, valueClass = '') =>
  el('div', { class: 'detail-tile' },
    el('div', { class: 'label' }, icon(iconName), label),
    el('div', { class: `value ${valueClass}`, text: value }),
    hint ? el('div', { class: 'hint', text: hint }) : null);

/** "▲ 12%" (spending up = bad, red) / "▼ 8%" (down = good, green) / "new". */
function changePill(change, { previousLabel } = {}) {
  if (change === null || change === undefined) return el('span', { class: 'change-pill new', text: 'new' });
  if (change === 0) return el('span', { class: 'change-pill new', text: '= same' });
  const up = change > 0;
  return el('span', {
    class: `change-pill ${up ? 'up' : 'down'}`,
    title: previousLabel ? `vs ${previousLabel}` : 'vs previous month',
    text: `${up ? '▲' : '▼'} ${Math.abs(change)}%`,
  });
}

// =============================================================================
// A) Monthly budget detail
// =============================================================================
export function openBudgetDetail(month = currentMonth()) {
  const body = el('div', { aria: { live: 'polite', busy: 'true' } }, skeletonList(5));
  const modal = openModal({ title: `Monthly budget · ${monthLabel(month, true)}`, body, footer: false, size: 'modal-lg' });
  const manageBtn = () => el('a', { class: 'btn btn-primary w-100', href: '#/budgets', onClick: () => modal.close() }, icon('bi-sliders'), 'Manage budgets');

  (async () => {
    let b;
    try {
      b = await api.get('/reports/budget', { month, today: todayIso() });
    } catch (err) {
      body.replaceChildren(emptyState('😵', 'Couldn’t load budget details', err.message));
      return;
    } finally {
      body.removeAttribute('aria-busy');
    }
    if (!modal.root.isConnected) return; // closed while loading

    if (!b.categories.length) {
      body.replaceChildren(emptyState('🎯', 'No budgets this month', 'Set a limit per category and this view will show how fast you’re spending and a safe daily amount.', manageBtn()));
      return;
    }

    const over = b.remaining < 0;
    const { days } = b;
    const safeHint = days.left === 0
      ? 'Month is finished'
      : over || b.safeDaily === 0
        ? 'Budget used up — try a no-spend day 🧊'
        : `per day for the next ${days.left} day${days.left === 1 ? '' : 's'} (incl. today)`;
    const forecastOk = b.forecast <= b.limit;

    body.replaceChildren(
      // Totals
      el('div', { class: 'd-flex flex-column flex-sm-row align-items-center gap-4 mb-4' },
        ring(b.percent, { size: 132, stroke: 13, color: b.status === 'ok' ? null : STATUS_COLOR[b.status], gradient: b.status === 'ok', sub: 'used' }),
        el('div', { class: 'row g-2 flex-grow-1 w-100' },
          el('div', { class: 'col-6' }, tile('Total budget', 'bi-wallet2', money(b.limit))),
          el('div', { class: 'col-6' }, tile('Spent', 'bi-cart3', money(b.spent), null, 'text-expense')),
          el('div', { class: 'col-6' }, tile(over ? 'Over budget by' : 'Remaining', over ? 'bi-exclamation-triangle' : 'bi-piggy-bank', money(Math.abs(b.remaining)), null, over ? 'text-expense' : 'text-income')),
          el('div', { class: 'col-6' }, tile('Used', 'bi-percent', `${b.percent}%`, STATUS_TEXT[b.status])))),
      // Insights
      el('h3', { class: 'h6 mb-2', text: 'Insights' }),
      el('div', { class: 'row g-2 mb-2' },
        el('div', { class: 'col-12 col-md-4' }, tile('Average daily spend', 'bi-speedometer2', days.elapsed ? money(wholeOrCents(b.avgDaily)) : '—', days.elapsed ? `over ${days.elapsed} day${days.elapsed === 1 ? '' : 's'} so far` : 'month hasn’t started')),
        el('div', { class: 'col-12 col-md-4' }, tile('Safe daily limit', 'bi-shield-check', b.safeDaily === null ? '—' : money(wholeOrCents(b.safeDaily, 'floor')), safeHint, b.safeDaily === 0 ? 'text-expense' : '')),
        el('div', { class: 'col-12 col-md-4' }, tile('Month-end forecast', 'bi-graph-up', money(wholeOrCents(b.forecast)),
          days.left === 0 ? 'actual total for the month' : forecastOk ? 'on track to stay within budget ✅' : `may exceed by ${money(wholeOrCents(b.forecastOver))} ⚠️`,
          forecastOk ? '' : 'text-expense'))),
      b.unbudgetedSpent > 0
        ? el('p', { class: 'small muted mb-3', text: `+ ${money(b.unbudgetedSpent)} spent in categories without a budget.` })
        : el('div', { class: 'mb-3' }),
      // Per-category
      el('h3', { class: 'h6 mb-2', text: 'By category' }),
      el('div', { class: 'd-flex flex-column gap-3 mb-4' }, b.categories.map((c) =>
        el('div', {},
          el('div', { class: 'd-flex align-items-center gap-2 mb-1' },
            el('span', { 'aria-hidden': 'true', text: c.categoryEmoji }),
            el('span', { class: 'fw-semibold flex-grow-1 text-truncate', text: c.categoryName }),
            el('span', { class: `status-pill ${c.status}`, text: STATUS_TEXT[c.status] })),
          el('div', { class: 'progress budget-bar', role: 'progressbar', aria: { label: `${c.categoryName}: ${c.percent}% of budget used`, valuenow: String(Math.min(100, c.percent)), valuemin: '0', valuemax: '100' } },
            el('div', { class: `progress-bar ${c.status}`, style: { width: `${Math.min(100, c.percent)}%` } })),
          el('div', { class: 'd-flex justify-content-between small mt-1 num' },
            el('span', { class: 'muted', text: `${money(c.spent)} of ${money(c.limitAmount)}` }),
            el('span', { class: c.remaining < 0 ? 'text-expense fw-semibold' : 'muted', text: c.remaining < 0 ? `${money(-c.remaining)} over · ${c.percent}%` : `${c.percent}%` }))))),
      manageBtn(),
    );
  })();
  return modal;
}

// =============================================================================
// B) Spending by category detail
// =============================================================================
export function openSpendingDetail(initialMonth = currentMonth()) {
  let month = initialMonth;
  let seq = 0;
  let lastSummary = null;
  const content = el('div', { aria: { live: 'polite' } });
  const body = el('div', {},
    el('div', { class: 'd-flex justify-content-center mb-3' }, monthPicker(month, (m) => { month = m; load(); })),
    content);
  const modal = openModal({
    title: 'Spending by category',
    body,
    footer: false,
    size: 'modal-lg',
    onClose: () => destroyWithin(body),
  });
  const alive = (my) => my === seq && modal.root.isConnected;

  async function load() {
    const my = ++seq;
    destroyWithin(body);
    content.replaceChildren(skeletonList(5));
    let r;
    try {
      r = await api.get('/reports/summary', { month });
    } catch (err) {
      if (alive(my)) content.replaceChildren(emptyState('😵', 'Couldn’t load spending', err.message));
      return;
    }
    if (!alive(my)) return;
    lastSummary = r;
    renderOverview(r);
  }

  function renderOverview(r) {
    destroyWithin(body);
    const cats = r.topCategories;
    if (!cats.length) {
      content.replaceChildren(emptyState('🧾', `No spending in ${monthLabel(month)}`, 'Try another month with the arrows above.'));
      return;
    }
    const prevLabel = monthLabel(shiftMonth(month, -1), true);
    const canvas = el('canvas', { role: 'img', aria: { label: `Spending by category in ${monthLabel(month)}: ${cats.map((c) => `${c.name} ${c.share}%`).join(', ')}` } });
    const medals = ['🥇', '🥈', '🥉'];
    content.replaceChildren(
      el('div', { class: 'row g-3 align-items-center mb-3' },
        el('div', { class: 'col-12 col-md-6' },
          el('div', { class: 'donut-wrap' },
            el('div', { class: 'chart-box', style: { width: '100%', height: '100%' } }, canvas),
            el('div', { class: 'donut-center' },
              el('div', {},
                el('div', { class: 'muted small fw-semibold', text: 'Spent' }),
                el('div', { class: 'value', text: money(r.totals.expense) }),
                el('div', { class: 'mt-1' }, changePill(r.change.expense, { previousLabel: prevLabel })))))),
        el('div', { class: 'col-12 col-md-6' },
          el('h3', { class: 'h6 mb-2', text: 'Top 3' }),
          el('div', { class: 'podium mb-3' }, cats.slice(0, 3).map((c, i) =>
            el('div', {},
              el('div', { class: 'medal', 'aria-hidden': 'true', text: medals[i] }),
              el('div', { class: 'small fw-semibold text-truncate mt-1', text: `${c.emoji} ${c.name}` }),
              el('div', { class: 'small num', text: `${c.share}%` })))),
          el('div', { class: 'detail-tile' },
            el('div', { class: 'label' }, icon('bi-arrow-left-right'), `Compared with ${prevLabel}`),
            el('div', { class: 'd-flex align-items-baseline gap-2 flex-wrap' },
              el('span', { class: 'value', text: money(r.totals.expense) }),
              changePill(r.change.expense, { previousLabel: prevLabel })),
            el('div', { class: 'hint', text: `${prevLabel}: ${money(r.previous.expense)}` })))),
      el('h3', { class: 'h6 mb-1', text: 'All categories' }),
      el('p', { class: 'small muted mb-2', text: 'Tap a category to see its transactions.' }),
      el('div', { class: 'tx-list', style: { marginInline: '-8px' } }, cats.map((c) =>
        el('button', { type: 'button', class: 'tx-item cat-row', onClick: () => showCategory(c), aria: { label: `${c.name}: ${money(c.total)}, ${c.share}% of spending. Show transactions` } },
          el('span', { class: 'tx-emoji', vars: { '--cat': c.color }, 'aria-hidden': 'true', text: c.emoji }),
          el('span', { class: 'tx-main' },
            el('span', { class: 'tx-title d-block', text: c.name }),
            el('span', { class: 'share-bar d-block mt-1', style: { maxWidth: '220px' } }, el('span', { style: { width: `${c.share}%`, background: c.color } }))),
          el('span', { class: 'text-end' },
            el('span', { class: 'tx-amount d-block', text: money(c.total) }),
            el('span', { class: 'd-flex gap-1 justify-content-end align-items-center' }, el('span', { class: 'share', text: `${c.share}%` }), changePill(c.change, { previousLabel: prevLabel }))),
          icon('bi-chevron-right', 'muted')))),
    );
    // Larger donut; tapping a slice opens that category.
    donut(canvas, {
      labels: cats.map((c) => `${c.emoji} ${c.name}`),
      values: cats.map((c) => c.total),
      colors: cats.map((c) => c.color),
      onClick: (i) => showCategory(cats[i]),
    });
  }

  async function showCategory(c) {
    const my = ++seq;
    destroyWithin(body);
    const back = el('button', { type: 'button', class: 'btn btn-ghost btn-sm mb-3', onClick: () => { seq++; renderOverview(lastSummary); } }, icon('bi-arrow-left'), 'All categories');
    content.replaceChildren(back, skeletonList(4));
    let d;
    try {
      d = await api.get(`/reports/category/${c.id}`, { month });
    } catch (err) {
      if (alive(my)) content.replaceChildren(back, emptyState('😵', 'Couldn’t load transactions', err.message));
      return;
    }
    if (!alive(my)) return;
    content.replaceChildren(
      back,
      el('div', { class: 'd-flex align-items-center gap-3 mb-3' },
        el('span', { class: 'tx-emoji', vars: { '--cat': d.category.color }, 'aria-hidden': 'true', text: d.category.emoji }),
        el('div', { class: 'min-w-0' },
          el('h3', { class: 'h5 mb-0 text-truncate', text: d.category.name }),
          el('div', { class: 'small muted', text: `${monthLabel(month)} · ${d.count} transaction${d.count === 1 ? '' : 's'}` }))),
      el('div', { class: 'row g-2 mb-3' },
        el('div', { class: 'col-6' }, tile('This month', 'bi-calendar3', money(d.total))),
        el('div', { class: 'col-6' }, el('div', { class: 'detail-tile' },
          el('div', { class: 'label' }, icon('bi-arrow-left-right'), 'Previous month'),
          el('div', { class: 'd-flex align-items-baseline gap-2 flex-wrap' }, el('span', { class: 'value', text: money(d.previous) }), changePill(d.change))))),
      el('h4', { class: 'h6 mb-2', text: d.count > d.transactions.length ? `Latest ${d.transactions.length}` : 'Transactions' }),
      d.transactions.length
        ? el('div', { class: 'tx-list', style: { marginInline: '-8px' } }, d.transactions.map((t) => txRow(t, () => { modal.close(); openTxSheet(t); })))
        : emptyState('🫙', 'Nothing here', 'No transactions in this category this month.'),
      el('a', { class: 'btn btn-ghost w-100 mt-3', href: `#/transactions?category=${c.id}`, onClick: () => modal.close() }, icon('bi-list-ul'), 'Open in Transactions'),
    );
  }

  load();
  return modal;
}
