import { api } from '../api.js';
import { store } from '../state.js';
import { el, icon, countUp, ring, emptyState, toastError } from '../ui.js';
import { donut, trendLine } from '../charts.js';
import { money, monthLabel, todayIso, currentMonth, greeting } from '../format.js';
import { rerender } from '../router.js';
import { openTxSheet } from '../components/txSheet.js';
import { openBudgetDetail, openSpendingDetail } from '../components/dashboardDetails.js';
import { recentList, recentSkeleton } from '../components/recentList.js';

const card = (cls, ...children) => el('div', { class: cls }, el('section', { class: 'card-bento hover-lift' }, ...children));

/**
 * Whole-card button (role="button", Enter/Space, focus ring) that opens a detail view.
 * The card contains no other interactive elements, so there is no nested-control problem.
 */
function clickableCard(cls, label, onOpen, ...children) {
  return el('div', { class: cls },
    el('section', {
      class: 'card-bento card-clickable',
      role: 'button',
      tabindex: '0',
      aria: { label, haspopup: 'dialog' },
      onClick: onOpen,
      onKeydown: (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      },
    }, ...children, el('span', { class: 'card-open-hint', 'aria-hidden': 'true' }, icon('bi-arrow-up-right'))));
}

function heroCard(d) {
  const bal = el('div', { class: 'balance mt-2 mb-3', aria: { live: 'polite' } });
  countUp(bal, d.balance);
  return el('div', { class: 'col-12 col-lg-8' },
    el('section', { class: 'card-bento card-hero', aria: { label: 'Balance' } },
      el('h2', { class: 'card-title-sm' }, icon('bi-wallet2'), 'Total balance'),
      bal,
      el('div', { class: 'd-flex flex-wrap gap-2' },
        el('span', { class: 'stat-chip' }, el('span', { class: 'dot', style: { background: '#3DFFA2' } }), `In ${money(d.totals.income)}`),
        el('span', { class: 'stat-chip' }, el('span', { class: 'dot', style: { background: '#FF5C7A' } }), `Out ${money(d.totals.expense)}`),
        el('span', { class: 'stat-chip' }, icon('bi-calendar3'), monthLabel(d.month, true))),
      el('div', { class: 'd-flex gap-2 mt-4' },
        el('button', { type: 'button', class: 'btn btn-light text-dark', onClick: () => openTxSheet() }, icon('bi-dash-lg'), 'Expense'),
        el('button', { type: 'button', class: 'btn', style: { background: 'rgba(255,255,255,.18)', color: '#fff' }, onClick: () => openTxSheet({ type: 'income' }) }, icon('bi-plus-lg'), 'Income'))));
}

function streakCard(s) {
  const days = Array.from({ length: 7 }, (_, i) => i);
  const msg = s.days === 0
    ? 'Log something today to start a streak!'
    : s.loggedToday ? `You’re on a ${s.days}-day streak 🔥 Keep it going!` : `Log today to keep your ${s.days}-day streak alive ⏳`;
  return card('col-12 col-md-6 col-lg-4',
    el('h2', { class: 'card-title-sm' }, icon('bi-lightning-charge'), 'Streak'),
    el('div', { class: 'd-flex align-items-center gap-3 my-3' },
      el('span', { class: 'fire', 'aria-hidden': 'true', text: s.days > 0 ? '🔥' : '🌱' }),
      el('div', {}, el('div', { class: 'stat-value', text: `${s.days} day${s.days === 1 ? '' : 's'}` }), el('div', { class: 'muted small', text: 'logged in a row' }))),
    el('div', { class: 'streak-days mb-3', 'aria-hidden': 'true' }, days.map((i) => el('span', { class: i < Math.min(7, s.days) ? 'on' : '' }))),
    el('p', { class: 'mb-0 small', text: msg }));
}

function budgetCard(b) {
  if (!b.count) {
    return card('col-12 col-md-6 col-lg-4',
      el('h2', { class: 'card-title-sm' }, icon('bi-pie-chart'), 'Monthly budget'),
      emptyState('🎯', 'No budgets yet', 'Set limits per category and get nudges before you overspend.', el('a', { class: 'btn btn-primary btn-sm', href: '#/budgets' }, 'Set a budget')));
  }
  const color = b.status === 'over' ? 'var(--expense)' : b.status === 'warning' ? 'var(--warning)' : null;
  const left = b.limit - b.spent;
  return clickableCard('col-12 col-md-6 col-lg-4',
    `Monthly budget: ${b.percent}% used, ${left >= 0 ? `${money(left)} left` : `${money(-left)} over`}. Open budget details`,
    () => openBudgetDetail(),
    el('h2', { class: 'card-title-sm' }, icon('bi-pie-chart'), 'Monthly budget'),
    el('div', { class: 'd-flex align-items-center gap-4 mt-3' },
      ring(b.percent, { size: 128, color, gradient: !color, sub: 'used' }),
      el('div', { class: 'min-w-0' },
        el('div', { class: 'muted small', text: left >= 0 ? 'Left to spend' : 'Over budget by' }),
        el('div', { class: `stat-value ${left >= 0 ? '' : 'text-expense'}`, text: money(Math.abs(left)) }),
        el('div', { class: 'muted small num', text: `${money(b.spent)} of ${money(b.limit)}` }))));
}

function donutCard(d, mounts) {
  if (!d.byCategory.length) {
    return clickableCard('col-12 col-md-6 col-lg-4', 'Spending by category: no spending yet this month. Open details to browse other months', () => openSpendingDetail(),
      el('h2', { class: 'card-title-sm' }, icon('bi-pie-chart-fill'), 'Spending by category'),
      emptyState('🧾', 'No spending yet', 'Your top categories will show up here. Tap to browse other months.'));
  }
  const canvas = el('canvas', { 'aria-hidden': 'true' });
  const top = d.byCategory.slice(0, 4);
  const node = clickableCard('col-12 col-md-6 col-lg-4',
    `Spending by category: ${top.map((c) => `${c.name} ${c.share}%`).join(', ')}. Open spending details`,
    () => openSpendingDetail(),
    el('h2', { class: 'card-title-sm mb-3' }, icon('bi-pie-chart-fill'), 'Spending by category'),
    el('div', { class: 'd-flex align-items-center gap-3' },
      el('div', { class: 'chart-box', style: { width: '130px', height: '130px', flex: '0 0 130px' } }, canvas),
      el('ul', { class: 'legend flex-grow-1 min-w-0' }, top.map((c) =>
        el('li', {}, el('span', { class: 'sw', style: { background: c.color } }), el('span', { class: 'text-truncate', text: `${c.emoji} ${c.name}` }), el('span', { class: 'val', text: `${c.share}%` }))))));
  mounts.push(() => donut(canvas, { labels: d.byCategory.map((c) => `${c.emoji} ${c.name}`), values: d.byCategory.map((c) => c.total), colors: d.byCategory.map((c) => c.color) }));
  return node;
}

/** Links get Space activation too (native links only react to Enter). */
const spaceActivates = (e) => {
  if (e.key === ' ') {
    e.preventDefault();
    e.currentTarget.click();
  }
};

/**
 * Savings goals card: each goal row and "All goals" are real links (role=link, Enter/Space);
 * a click anywhere else on the card also opens the Goals page. No role on the card itself,
 * so there are no nested interactive controls.
 */
function goalsCard(goals) {
  return el('div', { class: 'col-12 col-md-6 col-lg-4' },
    el('section', {
      class: 'card-bento card-clickable goals-card',
      aria: { labelledby: 'goals-card-title' },
      onClick: (e) => { if (!e.target.closest('a, button')) location.hash = '#/goals'; },
    },
    el('div', { class: 'd-flex justify-content-between align-items-center mb-3' },
      el('h2', { class: 'card-title-sm', id: 'goals-card-title' }, icon('bi-stars'), 'Savings goals'),
      linkPill('#/goals', 'All goals', 'Open all savings goals')),
    goals.length
      ? el('div', { class: 'd-flex flex-column gap-1' }, goals.map((g) =>
        el('a', {
          href: `#/goals?goal=${g.id}`,
          class: 'goal-row',
          onKeydown: spaceActivates,
          aria: { label: `${g.title}: ${Math.round(g.percent)}% saved, ${money(g.savedAmount)} of ${money(g.targetAmount)}. Open goal` },
        },
        el('div', { class: 'd-flex justify-content-between align-items-center small mb-1' },
          el('span', { class: 'fw-semibold text-truncate me-2', text: g.title }),
          g.reached ? el('span', { class: 'status-pill ok', text: 'Reached' }) : el('span', { class: 'muted num', text: `${Math.round(g.percent)}%` })),
        el('div', { class: 'progress', 'aria-hidden': 'true' },
          el('div', { class: 'progress-bar', style: { width: `${Math.min(100, g.percent)}%`, background: g.reached ? 'var(--income)' : 'var(--gradient)' } })))))
      : emptyState('🌟', 'Dream a little', 'Create a goal — a laptop, a trip, an emergency fund.', el('a', { class: 'btn btn-primary btn-sm', href: '#/goals' }, 'New goal'))));
}

function trendCard(d, mounts) {
  const hasData = d.trend.some((t) => t.income > 0 || t.expense > 0);
  const canvas = el('canvas', { role: 'img', aria: { label: 'Income and expense over the last 6 months' } });
  const node = el('div', { class: 'col-12 col-lg-8' },
    el('section', { class: 'card-bento' },
      el('h2', { class: 'card-title-sm mb-2' }, icon('bi-graph-up-arrow'), '6-month trend'),
      hasData
        ? el('div', { class: 'chart-box h-260' }, canvas)
        : emptyState('📈', 'No history yet', 'Your income and spending over the last 6 months will show up here.')));
  if (!hasData) return node;
  mounts.push(() => trendLine(canvas, {
    labels: d.trend.map((t) => monthLabel(t.month, true).split(' ')[0]),
    income: d.trend.map((t) => Number(t.income) || 0),
    expense: d.trend.map((t) => Number(t.expense) || 0),
  }));
  return node;
}

/** Pill-shaped ghost link used in card headers ("See all", "All goals"). */
export function linkPill(href, label, ariaLabel) {
  return el('a', { href, class: 'link-pill', onKeydown: spaceActivates, aria: ariaLabel ? { label: ariaLabel } : undefined },
    el('span', { text: label }), icon('bi-arrow-right'));
}

function recentCard(d, onEdit) {
  return el('div', { class: 'col-12 col-lg-4' },
    el('section', { class: 'card-bento recent-card', aria: { labelledby: 'recent-card-title' } },
      el('div', { class: 'd-flex justify-content-between align-items-center mb-1' },
        el('h2', { class: 'card-title-sm', id: 'recent-card-title' }, icon('bi-clock-history'), 'Recent'),
        linkPill('#/transactions', 'See all', 'See all transactions')),
      d.recent.length
        ? recentList(d.recent.slice(0, 5), { onEdit })
        : emptyState('✍️', 'No transactions yet', 'Tap + to add your first one.',
          el('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => onEdit() }, icon('bi-plus-lg'), 'Add transaction'))));
}

/** Loading state shaped like the real bento (the Recent card gets row skeletons). */
function homeSkeleton() {
  const block = (cls, h) => el('div', { class: cls }, el('div', { class: 'skeleton', style: { height: `${h}px` } }));
  return el('div', { class: 'row g-3', aria: { busy: 'true', label: 'Loading' } },
    block('col-12 col-lg-8', 190), block('col-12 col-md-6 col-lg-4', 190), block('col-12 col-md-6 col-lg-4', 240),
    block('col-12 col-md-6 col-lg-4', 240), block('col-12 col-md-6 col-lg-4', 240), block('col-12 col-lg-8', 300),
    el('div', { class: 'col-12 col-lg-4' }, el('section', { class: 'card-bento' }, el('div', { class: 'skeleton line mb-2', style: { width: '40%' } }), recentSkeleton())));
}

export async function render(view, ctx = { isCurrent: () => true }) {
  const user = store.get('user');
  const header = el('div', { class: 'page-head' },
    el('div', {},
      el('p', { class: 'muted mb-0 small fw-semibold', text: `${greeting()}, ${user.displayName.split(' ')[0]} 👋` }),
      el('h1', { text: 'Your money, this month' })));
  const grid = homeSkeleton();
  view.append(header, grid);

  try {
    // Fetched fresh on EVERY visit (no cached state between navigations).
    const d = await api.get('/reports/dashboard', { month: currentMonth(), today: todayIso() });
    if (!ctx.isCurrent()) return null; // user already left Home: don't build charts on detached canvases
    const mounts = [];
    grid.replaceWith(el('div', { class: 'row g-3 stagger' },
      heroCard(d), streakCard(d.streak), budgetCard(d.budget), donutCard(d, mounts), goalsCard(d.goals), trendCard(d, mounts), recentCard(d, openTxSheet)));
    mounts.forEach((mount) => mount()); // canvases are in the document now
  } catch (err) {
    if (!ctx.isCurrent()) return null;
    toastError(err);
    grid.replaceWith(emptyState('😵', 'Couldn’t load your dashboard', err.message, el('button', { class: 'btn btn-primary', onClick: () => rerender() }, 'Retry')));
  }
  // Any add/edit/delete refreshes the whole bento (balance, streak, charts…)
  const offs = [
    store.on('tx:changed', (e) => { if (e.action !== 'delete-optimistic' && e.action !== 'rollback') rerender(); }),
    store.on('goals:changed', () => rerender()), // Savings goals card updates immediately
  ];
  return () => offs.forEach((off) => off());
}
