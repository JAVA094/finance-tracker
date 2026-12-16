// Reports: analytics for a date range (one API call: GET /reports/overview).
// Sections: Overview (insights, KPIs, daily + cumulative) · Categories (donut + table,
// budgets, payment methods, income) · Patterns (weekday, heatmap, weeks, top lists,
// recurring) · Trends (12 months). Debt / savings transfers are excluded server-side.
import { api } from '../api.js';
import { store } from '../state.js';
import { el, icon, emptyState, openModal, txRow, skeletonList } from '../ui.js';
import { barChart, donut, cumulativeLine, simpleBars, stackedBars, trendCombo, sparkline, destroyAll } from '../charts.js';
import { money, compact, currentMonth, monthLabel, fullDate, shortDate, shiftMonth, todayIso, addDaysIso, METHODS, METHOD_PILL } from '../format.js';
import { monthPicker } from '../components/monthPicker.js';
import { chipScroller } from '../components/chipScroller.js';
import { downloadCsv } from './transactions.js';
import { openTxSheet } from '../components/txSheet.js';
import { openDayDetail } from '../components/dayDetail.js';

const MAX_DAYS = 731; // 24 months, same cap as the API
const METHOD_COLORS = { card: '#7C5CFF', cash: '#C6FF3D', wallet: '#FF5CAD', transfer: '#5CC8FF' };
const OTHER_COLOR = '#9A9AB0';
const DOW_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// ---------------------------------------------------------------- range helpers
const monthBounds = (m) => ({ from: `${m}-01`, to: addDaysIso(`${shiftMonth(m, 1)}-01`, -1) });
const daysIn = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
function rangeLabel(from, to) {
  if (from.slice(0, 7) === to.slice(0, 7) && from.endsWith('-01') && to === monthBounds(from.slice(0, 7)).to) return monthLabel(from.slice(0, 7));
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${shortDate(from)}${sameYear ? '' : ` ${from.slice(0, 4)}`} – ${shortDate(to)} ${to.slice(0, 4)}`;
}

// ---------------------------------------------------------------- small building blocks
function delta(change, { goodWhenUp = true, unit = '%', fmt } = {}) {
  if (change === null || change === undefined) return el('span', { class: 'delta flat', title: 'No previous data to compare' }, '— new');
  if (change === 0) return el('span', { class: 'delta flat', title: 'vs previous period' }, '● same');
  const up = change > 0;
  const good = up === goodWhenUp;
  const text = fmt ? fmt(Math.abs(change)) : `${Math.abs(change)}${unit}`;
  return el('span', { class: `delta ${good ? 'up-good' : 'up-bad'}`, title: 'vs previous period' },
    el('span', { 'aria-hidden': 'true', text: up ? '▲ ' : '▼ ' }),
    el('span', { class: 'visually-hidden', text: up ? 'up ' : 'down ' }), text);
}

function kpiTile(label, value, { cls = '', deltaNode, sub, wide = false, iconName } = {}) {
  return el('div', { class: wide ? 'col-12 col-md-6 col-xl-6' : 'col-6 col-md-4 col-xl-3' },
    el('section', { class: 'card-bento kpi-tile h-100' },
      el('h3', { class: 'card-title-sm mb-2' }, iconName ? icon(iconName) : null, label),
      el('div', { class: `kpi-value num ${cls}`, text: value }),
      el('div', { class: 'd-flex flex-wrap align-items-center gap-2 mt-1' }, deltaNode || null, sub ? el('span', { class: 'muted small text-truncate', text: sub }) : null)));
}

function card(title, iconName, ...children) {
  return el('section', { class: 'card-bento h-100' }, el('h3', { class: 'card-title-sm mb-3' }, icon(iconName), title), ...children);
}

/** Visually hidden data table: the text alternative for a chart. */
function srTable(caption, head, rows) {
  return el('table', { class: 'visually-hidden' },
    el('caption', { text: caption }),
    el('thead', {}, el('tr', {}, head.map((h) => el('th', { scope: 'col', text: h })))),
    el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c, i) => (i === 0 ? el('th', { scope: 'row', text: c }) : el('td', { text: c })))))));
}

const chartCanvas = (label) => el('canvas', { role: 'img', aria: { label } });

// ---------------------------------------------------------------- sections
function insightsCard(r) {
  const tones = { good: 'good', bad: 'bad', warning: 'warn', neutral: 'neutral' };
  return el('div', { class: 'col-12' },
    el('section', { class: 'card-bento insights-card' },
      el('h3', { class: 'card-title-sm mb-3' }, icon('bi-lightbulb'), 'Smart insights'),
      r.insights.length
        ? el('ul', { class: 'insights' }, r.insights.map((i) => el('li', { class: `insight ${tones[i.tone] || 'neutral'}` }, el('span', { class: 'insight-icon', 'aria-hidden': 'true' }, icon(i.icon)), el('span', { text: i.text }))))
        : el('p', { class: 'muted mb-0', text: 'Log a few more transactions and insights about your habits will appear here.' })));
}

function kpiRow(r) {
  const k = r.kpis;
  const c = r.change;
  const big = k.biggestExpense;
  return [
    kpiTile('Total income', money(k.income), { cls: 'text-income', deltaNode: delta(c.income, { goodWhenUp: true }), iconName: 'bi-arrow-down-left-circle' }),
    kpiTile('Total expenses', money(k.expense), { cls: 'text-expense', deltaNode: delta(c.expense, { goodWhenUp: false }), iconName: 'bi-arrow-up-right-circle' }),
    kpiTile('Net savings', money(k.net, { sign: true }), { cls: k.net >= 0 ? 'text-income' : 'text-expense', deltaNode: delta(c.net, { goodWhenUp: true, fmt: (v) => money(v) }), iconName: 'bi-piggy-bank' }),
    kpiTile('Savings rate', k.savingsRate === null ? '—' : `${k.savingsRate}%`, { deltaNode: c.savingsRate === null ? null : delta(c.savingsRate, { goodWhenUp: true, unit: ' pp' }), sub: k.savingsRate === null ? 'no income yet' : 'of income kept', iconName: 'bi-percent' }),
    kpiTile('Avg daily spend', money(k.avgDailySpend), { deltaNode: delta(c.avgDailySpend, { goodWhenUp: false }), sub: `${k.daysElapsed} day${k.daysElapsed === 1 ? '' : 's'}`, iconName: 'bi-calendar-day' }),
    kpiTile('Transactions', String(k.count), { deltaNode: delta(c.count, { goodWhenUp: true }), iconName: 'bi-receipt' }),
    kpiTile('No-spend days', String(k.noSpendDays), { deltaNode: delta(c.noSpendDays, { goodWhenUp: true, unit: ' d' }), sub: `of ${k.daysElapsed}`, iconName: 'bi-emoji-sunglasses' }),
    big
      ? kpiTile('Biggest expense', money(big.amount), { cls: 'text-expense', deltaNode: delta(c.biggestExpense, { goodWhenUp: false }), sub: `${big.categoryEmoji} ${big.note || big.categoryName} · ${shortDate(big.occurredOn)}`, iconName: 'bi-trophy' })
      : kpiTile('Biggest expense', '—', { sub: 'no expenses', iconName: 'bi-trophy' }),
  ];
}

/** Daily series, bucketed by week (> 62 days) or month (> 400 days) so bars stay readable. */
function bucket(daily) {
  if (daily.length <= 62) {
    return { unit: 'day', rows: daily.map((d) => ({ label: String(Number(d.date.slice(8))), title: fullDate(d.date), income: d.income, expense: d.expense })) };
  }
  const groups = new Map();
  const byMonth = daily.length > 400;
  daily.forEach((d, i) => {
    const key = byMonth ? d.date.slice(0, 7) : Math.floor(i / 7);
    if (!groups.has(key)) groups.set(key, { first: d.date, last: d.date, income: 0, expense: 0 });
    const g = groups.get(key);
    g.last = d.date;
    g.income += d.income;
    g.expense += d.expense;
  });
  return {
    unit: byMonth ? 'month' : 'week',
    rows: [...groups.values()].map((g) => (byMonth
      ? { label: monthLabel(g.first.slice(0, 7), true), title: monthLabel(g.first.slice(0, 7)), income: g.income, expense: g.expense }
      : { label: shortDate(g.first), title: `${shortDate(g.first)} – ${shortDate(g.last)}`, income: g.income, expense: g.expense })),
  };
}

function dailyCard(r, mounts) {
  const { unit, rows } = bucket(r.daily);
  const has = rows.some((x) => x.income > 0 || x.expense > 0);
  const canvas = chartCanvas(`Income and expenses by ${unit}. Total income ${money(r.kpis.income)}, total expenses ${money(r.kpis.expense)}.`);
  if (has) mounts.push(() => barChart(canvas, { labels: rows.map((x) => x.label), titles: rows.map((x) => x.title), income: rows.map((x) => x.income), expense: rows.map((x) => x.expense) }));
  return el('div', { class: 'col-12 col-xl-7' },
    card(`Income vs expenses by ${unit}`, 'bi-bar-chart',
      has
        ? [el('div', { class: 'chart-box h-300' }, canvas), srTable(`Income and expenses by ${unit}`, [unit, 'Income', 'Expenses'], rows.filter((x) => x.income || x.expense).map((x) => [x.title, money(x.income), money(x.expense)]))]
        : emptyState('📉', 'No activity in this period', 'Income and expenses will appear here day by day.')));
}

function cumulativeCard(r, mounts) {
  const cur = r.cumulative.current;
  const prev = r.cumulative.previous;
  const n = Math.max(cur.length, prev.length);
  const has = cur.some((v) => v > 0) || prev.some((v) => v > 0);
  const lastCur = [...cur].reverse().find((v) => v !== null) ?? 0;
  const sameDayPrev = prev[Math.min(prev.length, cur.filter((v) => v !== null).length) - 1] ?? 0;
  const diff = lastCur - sameDayPrev;
  const canvas = chartCanvas(`Cumulative spending: ${money(lastCur)} so far vs ${money(sameDayPrev)} at the same point of the previous period.`);
  if (has) {
    mounts.push(() => cumulativeLine(canvas, {
      labels: Array.from({ length: n }, (_, i) => String(i + 1)),
      current: Array.from({ length: n }, (_, i) => (i < cur.length ? cur[i] : null)),
      previous: Array.from({ length: n }, (_, i) => (i < prev.length ? prev[i] : null)),
      titles: r.daily.map((d) => shortDate(d.date)),
      prevTitles: r.cumulative.previousDates.map((d) => shortDate(d)),
    }));
  }
  return el('div', { class: 'col-12 col-xl-5' },
    card('Cumulative spending vs previous period', 'bi-graph-up',
      has
        ? [
          el('p', { class: 'small mb-2' },
            el('span', { class: `fw-bold ${diff > 0 ? 'text-expense' : 'text-income'}`, text: diff === 0 ? 'Same pace' : `${money(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'}` }),
            el('span', { class: 'muted', text: ' than at this point last period' })),
          el('div', { class: 'chart-box h-260' }, canvas),
        ]
        : emptyState('📈', 'Nothing to compare yet', 'Spending in this and the previous period will be drawn here.')));
}

function categoriesCard(r, mounts, drill) {
  const cats = r.categories;
  if (!cats.length) {
    return el('div', { class: 'col-12' }, card('Spending by category', 'bi-pie-chart-fill', emptyState('🧾', 'No spending in this period', 'Expenses by category will show up here.')));
  }
  const canvas = chartCanvas(`Spending by category: ${cats.slice(0, 5).map((c) => `${c.name} ${c.share}%`).join(', ')}`);
  mounts.push(() => donut(canvas, { labels: cats.map((c) => `${c.emoji} ${c.name}`), values: cats.map((c) => c.total), colors: cats.map((c) => c.color), onClick: (i) => drill(cats[i]) }));
  const changeCell = (c) => (c.change === null ? el('span', { class: 'muted small', text: 'new' }) : delta(c.change, { goodWhenUp: false }));
  const table = el('div', { class: 'table-responsive cat-table-wrap' },
    el('table', { class: 'cat-table' },
      el('caption', { class: 'visually-hidden', text: 'Spending by category with share, number of transactions, average, change vs previous period and 6-month trend' }),
      el('thead', {}, el('tr', {},
        el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', class: 'text-end', text: 'Amount' }), el('th', { scope: 'col', class: 'text-end d-none d-sm-table-cell', text: 'Share' }),
        el('th', { scope: 'col', class: 'text-end d-none d-sm-table-cell', text: 'Tx' }), el('th', { scope: 'col', class: 'text-end d-none d-md-table-cell', text: 'Avg / tx' }),
        el('th', { scope: 'col', class: 'text-end', text: 'vs prev' }), el('th', { scope: 'col', class: 'text-end d-none d-sm-table-cell', text: '6 mo' }))),
      el('tbody', {}, cats.map((c) => el('tr', { class: 'cat-row', onClick: (e) => { if (!e.target.closest('button')) drill(c); } },
        el('th', { scope: 'row' },
          el('button', { type: 'button', class: 'cat-link', onClick: () => drill(c), aria: { label: `${c.name}: show its transactions` } },
            el('span', { class: 'sw', style: { background: c.color }, 'aria-hidden': 'true' }), el('span', { 'aria-hidden': 'true', text: c.emoji }), el('span', { class: 'text-truncate', text: c.name }))),
        el('td', { class: 'text-end num fw-semibold', text: money(c.total) }),
        el('td', { class: 'text-end num d-none d-sm-table-cell', text: `${c.share}%` }),
        el('td', { class: 'text-end num d-none d-sm-table-cell', text: String(c.count) }),
        el('td', { class: 'text-end num d-none d-md-table-cell', text: money(c.avg >= 100 ? Math.round(c.avg) : c.avg) }), // whole units: an average does not need cents
        el('td', { class: 'text-end' }, changeCell(c)),
        el('td', { class: 'text-end d-none d-sm-table-cell', style: { color: c.color } }, sparkline(c.spark, { label: `${c.name}, last 6 months: ${c.spark.map((v) => compact(v)).join(', ')}` })))))));
  return el('div', { class: 'col-12' },
    card('Spending by category', 'bi-pie-chart-fill',
      el('div', { class: 'row g-3 align-items-center' },
        el('div', { class: 'col-12 col-md-4' }, el('div', { class: 'chart-box donut-box' }, canvas), el('p', { class: 'muted small text-center mt-2 mb-0', text: 'Tap a slice or a row to see its transactions' })),
        el('div', { class: 'col-12 col-md-8 min-w-0' }, table))));
}

function budgetsCard(r) {
  const manage = el('a', { href: '#/budgets', class: 'link-pill' }, el('span', { text: 'Manage' }), icon('bi-arrow-right'));
  const head = el('div', { class: 'd-flex justify-content-between align-items-center mb-3' }, el('h3', { class: 'card-title-sm' }, icon('bi-bullseye'), 'Budget vs actual'), manage);
  if (!r.budgets.length) {
    return el('div', { class: 'col-12 col-lg-6' }, el('section', { class: 'card-bento h-100' }, head, emptyState('🎯', 'No budgets in this period', 'Set monthly limits to compare them with what you actually spent.')));
  }
  const label = { ok: 'On track', warning: 'Close to limit', over: 'Over budget' };
  const iconFor = { ok: 'bi-check-circle', warning: 'bi-exclamation-triangle', over: 'bi-x-octagon' };
  return el('div', { class: 'col-12 col-lg-6' },
    el('section', { class: 'card-bento h-100' }, head,
      el('ul', { class: 'list-unstyled d-flex flex-column gap-3 mb-0' }, r.budgets.map((b) => el('li', {},
        el('div', { class: 'd-flex align-items-center gap-2 mb-1 small' },
          el('span', { 'aria-hidden': 'true', text: b.emoji }), el('span', { class: 'fw-semibold text-truncate flex-grow-1', text: b.name }),
          el('span', { class: `status-pill ${b.status}` }, icon(iconFor[b.status]), ` ${label[b.status]}`)),
        el('div', { class: 'bva-bar', role: 'img', aria: { label: `${b.name}: ${money(b.spent)} of ${money(b.limit)}, ${b.percent}%` } },
          el('span', { class: `fill ${b.status}`, style: { width: `${Math.min(100, b.percent)}%` } })),
        el('div', { class: 'd-flex justify-content-between muted small mt-1 num' }, el('span', { text: `${money(b.spent)} of ${money(b.limit)}${b.months > 1 ? ` (${b.months} months)` : ''}` }), el('span', { class: 'fw-semibold', text: `${b.percent}%` })))))));
}

function methodsCard(r, mounts) {
  const rows = r.methods;
  if (!rows.length) return el('div', { class: 'col-12 col-md-6 col-lg-6' }, card('Payment methods', 'bi-credit-card', emptyState('💳', 'No payments yet', 'How you pay (cash, card, wallet, transfer) will show here.')));
  const canvas = chartCanvas(`Payment methods: ${rows.map((m) => `${METHOD_PILL[m.method]} ${m.share}%`).join(', ')}`);
  mounts.push(() => donut(canvas, { labels: rows.map((m) => METHOD_PILL[m.method]), values: rows.map((m) => m.total), colors: rows.map((m) => METHOD_COLORS[m.method]) }));
  return el('div', { class: 'col-12 col-md-6 col-lg-6' },
    card('Payment methods', 'bi-credit-card',
      el('div', { class: 'd-flex align-items-center gap-3' },
        el('div', { class: 'chart-box', style: { width: '128px', height: '128px', flex: '0 0 128px' } }, canvas),
        el('ul', { class: 'legend flex-grow-1 min-w-0' }, rows.map((m) => el('li', {},
          el('span', { class: 'sw', style: { background: METHOD_COLORS[m.method] } }), icon(METHODS[m.method].icon),
          el('span', { class: 'text-truncate', text: METHOD_PILL[m.method] }),
          el('span', { class: 'val', text: `${m.share}% · ${money(m.total)}` })))))));
}

function incomeCard(r, mounts) {
  const src = r.incomeSources;
  const t = r.incomeTrend;
  const hasTrend = t.series.some((s) => s.values.some((v) => v > 0));
  const canvas = chartCanvas(`Income by source over the last 6 months: ${t.series.map((s) => `${s.name} ${compact(s.values.reduce((a, b) => a + b, 0))}`).join(', ')}`);
  if (hasTrend) {
    mounts.push(() => stackedBars(canvas, {
      labels: t.months.map((m) => monthLabel(m, true).split(' ')[0]),
      series: t.series.map((s) => ({ label: s.name, values: s.values, color: s.color || OTHER_COLOR })),
    }));
  }
  return el('div', { class: 'col-12' },
    card('Income sources', 'bi-cash-stack', el('div', { class: 'row g-3' }, el('div', { class: 'col-12 col-lg-5' },
      src.length
        ? el('ul', { class: 'list-unstyled d-flex flex-column gap-3 mb-3' }, src.map((c) => el('li', {},
          el('div', { class: 'd-flex align-items-center gap-2 mb-1 small' },
            el('span', { 'aria-hidden': 'true', text: c.emoji }), el('span', { class: 'fw-semibold flex-grow-1 text-truncate', text: c.name }),
            c.change === null ? null : delta(c.change, { goodWhenUp: true }),
            el('span', { class: 'fw-bold num', text: money(c.total) })),
          el('div', { class: 'share-bar', role: 'img', aria: { label: `${c.share}% of income` } }, el('span', { style: { width: `${c.share}%`, background: c.color } })))))
        : el('p', { class: 'muted', text: 'No income in this period.' })),
      el('div', { class: 'col-12 col-lg-7' }, hasTrend
        ? [el('div', { class: 'muted small mb-1', text: 'Last 6 months' }), el('div', { class: 'chart-box h-220' }, canvas),
          srTable('Income by source, last 6 months', ['Source', ...t.months.map((m) => monthLabel(m, true))], t.series.map((s) => [s.name, ...s.values.map((v) => money(v))]))]
        : emptyState('💸', 'No income history', 'Income by source over the last 6 months will appear here.')))));
}

function weekdayCard(r, mounts) {
  const w = r.patterns.weekday;
  const has = w.some((d) => d.total > 0);
  const top = has ? w.reduce((a, b) => (b.total > a.total ? b : a)) : null;
  const canvas = chartCanvas(has ? `Spending by weekday. Highest: ${top.label}, ${money(top.total)}.` : 'No spending by weekday');
  if (has) mounts.push(() => simpleBars(canvas, { labels: DOW_SHORT, values: w.map((d) => d.total), titles: w.map((d) => `${d.label} · avg ${money(d.avg)} per day`), highlight: w.indexOf(top) }));
  return el('div', { class: 'col-12 col-md-6' },
    card('Spending by day of week', 'bi-calendar-week',
      has
        ? [el('p', { class: 'small mb-2' }, el('span', { class: 'muted', text: 'You spend most on ' }), el('strong', { text: `${top.label}s` })),
          el('div', { class: 'chart-box h-220' }, canvas),
          srTable('Spending by weekday', ['Day', 'Total', 'Average per day'], w.map((d) => [d.label, money(d.total), money(d.avg)]))]
        : emptyState('🗓️', 'No spending yet', 'See which weekday costs you the most.')));
}

/** Calendar heatmap: a month-style calendar (≤ 62 days) or a weeks × weekdays grid (longer). */
const cellLabel = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' });

/**
 * Spending calendar. Every past day is a real <button> (future days are disabled):
 * one roving tab stop, arrow keys move between days (±1 / ±7), Enter/Space opens the day.
 * cal = { selected, onPick(date) }.
 */
function heatmapCard(r, cal) {
  const days = r.daily;
  const max = Math.max(0, ...days.map((d) => d.expense));
  const level = (v) => (v <= 0 || max === 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
  const compactGrid = days.length > 62;
  const firstDow = (new Date(`${days[0].date}T00:00:00`).getDay() + 6) % 7; // Monday = 0
  const pastDays = days.filter((d) => d.date <= r.today);
  // the tab stop: the selected day, else today, else the last past day of the range
  const tabDate = [cal.selected, r.today, pastDays[pastDays.length - 1]?.date].find((x) => x && pastDays.some((d) => d.date === x));
  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(el('span', { class: 'hm-cell blank', 'aria-hidden': 'true' }));
  for (const d of days) {
    const future = d.date > r.today;
    const label = `${cellLabel(d.date)}, ${future ? 'upcoming' : d.expense ? `spent ${money(d.expense)}` : 'no spending'}`;
    cells.push(el('button', {
      type: 'button',
      class: `hm-cell l${level(d.expense)}${future ? ' future' : ''}${d.date === r.today ? ' today' : ''}${d.date === cal.selected ? ' selected' : ''}`,
      dataset: { date: d.date },
      disabled: future,
      tabindex: d.date === tabDate ? '0' : '-1',
      title: label,
      aria: { label, pressed: String(d.date === cal.selected), ...(d.date === r.today ? { current: 'date' } : {}) },
      onClick: () => cal.onPick(d.date),
    }, compactGrid ? null : el('span', { class: 'hm-num', 'aria-hidden': 'true', text: String(Number(d.date.slice(8))) })));
  }
  const grid = el('div', { class: `hm-grid ${compactGrid ? 'hm-compact' : ''}`, role: 'group', aria: { label: 'Spending calendar: choose a day to see what you spent' } }, cells);
  // Arrow keys: calendar = ←/→ one day, ↑/↓ one week; compact grid (columns are weeks) = the other way round
  grid.addEventListener('keydown', (e) => {
    const steps = compactGrid
      ? { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }
      : { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const btns = [...grid.querySelectorAll('button.hm-cell:not([disabled])')];
    const i = btns.indexOf(document.activeElement);
    if (i < 0) return;
    let j = null;
    if (steps[e.key]) j = Math.max(0, Math.min(btns.length - 1, i + steps[e.key]));
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = btns.length - 1;
    if (j === null) return;
    e.preventDefault();
    btns[i].tabIndex = -1;
    btns[j].tabIndex = 0;
    btns[j].focus();
  });
  const top = [...days].filter((d) => d.expense > 0).sort((a, b) => b.expense - a.expense).slice(0, 3);
  return el('div', { class: 'col-12 col-md-6' },
    card('Spending calendar', 'bi-grid-3x3',
      el('p', { class: 'muted small mb-2', text: 'Tap a day to see what you spent on.' }),
      el('div', { class: compactGrid ? 'hm-scroll' : '' },
        compactGrid ? null : el('div', { class: 'hm-grid hm-head', 'aria-hidden': 'true' }, DOW_SHORT.map((d) => el('span', { text: d.slice(0, 2) }))),
        grid),
      el('div', { class: 'd-flex align-items-center justify-content-end gap-1 mt-2 muted small', 'aria-hidden': 'true' },
        'Less', [0, 1, 2, 3, 4].map((l) => el('span', { class: `hm-cell hm-key l${l}` })), 'More'),
      srTable('Heaviest spending days', ['Day', 'Spent'], top.map((d) => [fullDate(d.date), money(d.expense)]))));
}

function weeklyCard(r) {
  const weeks = r.patterns.weekly;
  const max = Math.max(0, ...weeks.map((w) => w.total));
  return el('div', { class: 'col-12 col-md-6 col-xl-4' },
    card('Weekly breakdown', 'bi-bar-chart-steps',
      max === 0
        ? emptyState('📆', 'No spending yet', 'Which part of the month costs the most.')
        : el('ul', { class: 'list-unstyled d-flex flex-column gap-3 mb-0' }, weeks.map((w) => el('li', {},
          el('div', { class: 'd-flex justify-content-between small mb-1' },
            el('span', {}, el('strong', { text: w.label }), el('span', { class: 'muted', text: ` · days ${w.days}` })),
            el('span', { class: 'num fw-semibold', text: money(w.total) })),
          el('div', { class: 'share-bar', role: 'img', aria: { label: `${w.label}: ${money(w.total)}` } },
            el('span', { style: { width: `${max ? (w.total / max) * 100 : 0}%`, background: w.total === max ? 'var(--expense)' : 'var(--primary)' } })))))));
}

function topExpensesCard(r) {
  return el('div', { class: 'col-12 col-md-6 col-xl-4' },
    card('Top 5 expenses', 'bi-trophy',
      r.topExpenses.length
        ? el('ol', { class: 'rank-list' }, r.topExpenses.map((t, i) => el('li', {},
          el('button', { type: 'button', class: 'rank-row', onClick: () => openTxSheet({ ...t, type: 'expense' }), aria: { label: `${i + 1}. ${t.note || t.categoryName}, ${money(t.amount)}, ${fullDate(t.occurredOn)}. Edit` } },
            el('span', { class: 'rank', 'aria-hidden': 'true', text: String(i + 1) }),
            el('span', { class: 'tx-emoji', vars: { '--cat': t.categoryColor }, 'aria-hidden': 'true', text: t.categoryEmoji }),
            el('span', { class: 'min-w-0 flex-grow-1' }, el('span', { class: 'd-block fw-semibold text-truncate', text: t.note || t.categoryName }), el('span', { class: 'd-block muted small', text: `${t.categoryName} · ${shortDate(t.occurredOn)}` })),
            el('span', { class: 'num fw-bold text-expense text-nowrap', text: money(t.amount) })))))
        : emptyState('🏆', 'No expenses yet', 'Your biggest purchases will be listed here.')));
}

function topNotesCard(r) {
  const max = Math.max(0, ...r.topNotes.map((n) => n.total));
  return el('div', { class: 'col-12 col-md-6 col-xl-4' },
    card('Top merchants & notes', 'bi-shop',
      r.topNotes.length
        ? el('ul', { class: 'list-unstyled d-flex flex-column gap-3 mb-0' }, r.topNotes.map((n) => el('li', {},
          el('div', { class: 'd-flex align-items-center gap-2 small mb-1' },
            el('span', { class: 'fw-semibold text-truncate flex-grow-1', text: n.label }), el('span', { class: 'muted', text: `${n.count}×` }), el('span', { class: 'num fw-bold', text: money(n.total) })),
          el('div', { class: 'share-bar', 'aria-hidden': 'true' }, el('span', { style: { width: `${max ? (n.total / max) * 100 : 0}%`, background: 'var(--gradient)' } })))))
        : emptyState('🏷️', 'No notes yet', 'Add a note like “Korzinka” to a transaction to see where your money goes.')));
}

function recurringCard(r) {
  const rec = r.recurring;
  const manage = el('a', { href: '#/recurring', class: 'link-pill' }, el('span', { text: 'Manage' }), icon('bi-arrow-right'));
  const head = el('div', { class: 'd-flex justify-content-between align-items-center mb-3' }, el('h3', { class: 'card-title-sm' }, icon('bi-arrow-repeat'), 'Recurring & subscriptions'), manage);
  const expenses = rec.items.filter((x) => x.type === 'expense');
  if (!expenses.length) {
    return el('div', { class: 'col-12 col-md-6 col-xl-12' }, el('section', { class: 'card-bento h-100' }, head, emptyState('🔁', 'No subscriptions', 'Add rent, Spotify or iCloud as recurring to see what they cost each month.')));
  }
  return el('div', { class: 'col-12 col-md-6 col-xl-12' },
    el('section', { class: 'card-bento h-100' }, head,
      el('div', { class: 'row g-2 mb-3' },
        el('div', { class: 'col-6' }, el('div', { class: 'mini-stat' }, el('span', { class: 'muted small', text: 'Per month' }), el('strong', { class: 'num', text: money(rec.monthlyTotal) }))),
        el('div', { class: 'col-6' }, el('div', { class: 'mini-stat' }, el('span', { class: 'muted small', text: 'Share of spending' }), el('strong', { class: 'num', text: rec.shareOfSpending === null ? '—' : `${rec.shareOfSpending}%` })))),
      el('ul', { class: 'list-unstyled rec-list mb-2' }, expenses.map((x) => el('li', { class: 'd-flex align-items-center gap-2' },
        el('span', { class: 'tx-emoji sm', vars: { '--cat': x.categoryColor }, 'aria-hidden': 'true', text: x.categoryEmoji }),
        el('span', { class: 'min-w-0 flex-grow-1' }, el('span', { class: 'd-block fw-semibold text-truncate small', text: x.note || x.categoryName }), el('span', { class: 'd-block muted small', text: `${x.frequency === 'weekly' ? 'Weekly' : 'Monthly'} · next ${shortDate(x.nextRun)}` })),
        el('span', { class: 'text-end' }, el('span', { class: 'd-block num fw-bold small', text: money(x.amount) }), x.frequency === 'weekly' ? el('span', { class: 'd-block muted small num', text: `≈ ${money(x.monthly)}/mo` }) : null)))),
      el('p', { class: 'muted small mb-0', text: `Charged in this period: ${money(rec.chargedInPeriod.total)} (${rec.chargedInPeriod.share}% of spending).` })));
}

function trendCard(r, mounts) {
  const t = r.trend;
  const has = t.some((m) => m.income > 0 || m.expense > 0);
  const canvas = chartCanvas(`Income, expenses and net for the 12 months up to ${monthLabel(t[t.length - 1].month)}`);
  if (has) {
    mounts.push(() => trendCombo(canvas, {
      labels: t.map((m) => monthLabel(m.month, true).split(' ')[0]),
      titles: t.map((m) => monthLabel(m.month)),
      income: t.map((m) => m.income), expense: t.map((m) => m.expense), net: t.map((m) => m.net),
    }));
  }
  const best = has ? t.reduce((a, b) => (b.net > a.net ? b : a)) : null;
  return el('div', { class: 'col-12' },
    card('12-month trend', 'bi-graph-up-arrow',
      has
        ? [el('p', { class: 'small mb-2' }, el('span', { class: 'muted', text: 'Best month: ' }), el('strong', { text: `${monthLabel(best.month)} (${money(best.net, { sign: true })})` })),
          el('div', { class: 'chart-box h-300' }, canvas),
          srTable('Income, expenses and net by month', ['Month', 'Income', 'Expenses', 'Net'], t.map((m) => [monthLabel(m.month), money(m.income), money(m.expense), money(m.net, { sign: true })]))]
        : emptyState('📈', 'No history yet', 'Your income, spending and net by month will appear here.')));
}

const section = (id, title, ...cols) => el('section', { class: 'report-section', id, aria: { labelledby: `${id}-h` } },
  el('h2', { class: 'report-section-title', id: `${id}-h`, text: title }), el('div', { class: 'row g-3 stagger' }, ...cols));

function loadingSkeleton() {
  const b = (cls, h) => el('div', { class: cls }, el('div', { class: 'skeleton', style: { height: `${h}px` } }));
  return el('div', { class: 'row g-3', aria: { busy: 'true', label: 'Loading report' } },
    b('col-12', 120), ...Array.from({ length: 8 }, () => b('col-6 col-md-4 col-xl-3', 112)), b('col-12 col-xl-7', 340), b('col-12 col-xl-5', 340), b('col-12', 300));
}

// ---------------------------------------------------------------- page
export async function render(view, ctx = { isCurrent: () => true }) {
  const now = currentMonth();
  const state = { mode: 'month', month: now, ...monthBounds(now) };

  const exportBtn = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: (e) => downloadCsv({ from: state.from, to: state.to }, e.currentTarget) }, icon('bi-filetype-csv'), 'Export CSV');
  const printBtn = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => window.print() }, icon('bi-printer'), 'Print / PDF');

  // ---- range selector
  const presets = [
    { key: 'this', label: 'This month' }, { key: 'last', label: 'Last month' }, { key: '3m', label: 'Last 3 months' },
    { key: 'year', label: 'Year' }, { key: 'custom', label: 'Custom' },
  ];
  const chips = presets.map((p) => el('button', { type: 'button', class: 'chip', role: 'radio', dataset: { key: p.key }, onClick: () => choose(p.key) }, p.label));
  const chipRow = el('div', { class: 'chip-scroller range-chips', role: 'radiogroup', aria: { label: 'Report period' } }, chips);
  chipScroller(chipRow);
  const pickerSlot = el('div', { class: 'picker-slot' });
  const fromIn = el('input', { type: 'date', class: 'form-control form-control-sm', id: 'rep-from', aria: { label: 'From date' } });
  const toIn = el('input', { type: 'date', class: 'form-control form-control-sm', id: 'rep-to', aria: { label: 'To date' } });
  const customErr = el('div', { class: 'field-error small', aria: { live: 'polite' } });
  const customForm = el('form', { class: 'custom-range d-none', novalidate: true, onSubmit: (e) => { e.preventDefault(); applyCustom(); } },
    el('label', { class: 'visually-hidden', for: 'rep-from', text: 'From' }), fromIn,
    el('span', { class: 'muted', 'aria-hidden': 'true', text: '→' }),
    el('label', { class: 'visually-hidden', for: 'rep-to', text: 'To' }), toIn,
    el('button', { type: 'submit', class: 'btn btn-primary btn-sm' }, 'Apply'), customErr);
  const rangeText = el('p', { class: 'muted small mb-0 range-text', aria: { live: 'polite' } });

  const activeKey = () => {
    if (state.mode === 'month') return state.month === now ? 'this' : state.month === shiftMonth(now, -1) ? 'last' : null;
    return state.mode;
  };
  function syncControls() {
    const k = activeKey();
    chips.forEach((c) => c.setAttribute('aria-checked', String(c.dataset.key === k)));
    pickerSlot.replaceChildren(state.mode === 'month' ? monthPicker(state.month, (m) => { state.month = m; Object.assign(state, monthBounds(m)); syncControls(); load(); }) : el('span', { class: 'range-pill', text: rangeLabel(state.from, state.to) }));
    customForm.classList.toggle('d-none', state.mode !== 'custom');
  }
  function choose(key) {
    if (key === 'this' || key === 'last') {
      state.mode = 'month';
      state.month = key === 'this' ? now : shiftMonth(now, -1);
      Object.assign(state, monthBounds(state.month));
    } else if (key === '3m') {
      state.mode = '3m';
      state.from = monthBounds(shiftMonth(now, -2)).from;
      state.to = monthBounds(now).to;
    } else if (key === 'year') {
      state.mode = 'year';
      state.from = `${now.slice(0, 4)}-01-01`;
      state.to = `${now.slice(0, 4)}-12-31`;
    } else {
      state.mode = 'custom';
      fromIn.value = state.from;
      toIn.value = state.to;
      syncControls();
      fromIn.focus();
      return; // applied with the Apply button
    }
    syncControls();
    load();
  }
  function applyCustom() {
    const from = fromIn.value;
    const to = toIn.value;
    let msg = '';
    if (!from || !to) msg = 'Pick both dates.';
    else if (from > to) msg = 'The start date must be before the end date.';
    else if (daysIn(from, to) > MAX_DAYS) msg = 'Pick a range of at most 24 months.';
    customErr.textContent = msg;
    [fromIn, toIn].forEach((i) => i.setAttribute('aria-invalid', String(Boolean(msg))));
    if (msg) return;
    state.from = from;
    state.to = to;
    syncControls();
    load();
  }

  // ---- section tabs (anchored, sticky; not one endless scroll on mobile)
  const tabs = [['rep-overview', 'Overview'], ['rep-categories', 'Categories'], ['rep-patterns', 'Patterns'], ['rep-trends', 'Trends']];
  const tabBtns = tabs.map(([id, label]) => el('button', { type: 'button', class: 'chip', dataset: { target: id }, onClick: () => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, label));
  const nav = el('nav', { class: 'report-nav chip-scroller', aria: { label: 'Report sections' } }, tabBtns);
  chipScroller(nav);

  const content = el('div', { class: 'report-content' });
  view.append(
    el('div', { class: 'page-head report-head' },
      el('div', {}, el('h1', { text: 'Reports' }), rangeText),
      el('div', { class: 'd-flex gap-2 flex-wrap report-actions' }, exportBtn, printBtn)),
    el('div', { class: 'report-controls card-bento' }, chipRow, el('div', { class: 'd-flex flex-wrap align-items-center gap-2' }, pickerSlot, customForm)),
    nav,
    content);
  syncControls();

  // highlight the tab of the section in view
  let spy = null;
  const watch = () => {
    spy?.disconnect();
    spy = new IntersectionObserver((entries) => {
      entries.filter((e) => e.isIntersecting).forEach((e) => tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.target === e.target.id)));
    }, { rootMargin: '-30% 0px -60% 0px' });
    content.querySelectorAll('.report-section').forEach((s) => spy.observe(s));
  };

  // ---- Spending calendar → day detail
  /** Moves the visible selection (and the roving tab stop) to a day, if it is in the grid. */
  function selectCell(date) {
    state.selectedDay = date;
    content.querySelectorAll('.hm-cell.selected').forEach((c) => { c.classList.remove('selected'); c.setAttribute('aria-pressed', 'false'); });
    const cell = content.querySelector(`.hm-cell[data-date="${date}"]`);
    if (!cell) return null;
    cell.classList.add('selected');
    cell.setAttribute('aria-pressed', 'true');
    content.querySelectorAll('.hm-grid button.hm-cell[tabindex="0"]').forEach((c) => { c.tabIndex = -1; });
    cell.tabIndex = 0;
    return cell;
  }
  function openDay(date) {
    selectCell(date);
    openDayDetail(date, {
      onDateChange: (d) => { if (view.isConnected) selectCell(d); },
      // closed by the user → focus goes back to the selected day in the calendar
      onClosed: ({ byUser, date: last }) => { if (byUser && view.isConnected) selectCell(last)?.focus({ preventScroll: false }); },
    });
  }

  async function drill(c) {
    const body = el('div', {}, skeletonList(4));
    const m = openModal({ title: `${c.emoji} ${c.name}`, body, footer: false });
    try {
      const res = await api.get('/transactions', { categoryId: c.id, type: 'expense', from: state.from, to: state.to, limit: 100, sort: 'date_desc' });
      body.replaceChildren(
        el('div', { class: 'd-flex flex-wrap gap-2 mb-3' },
          el('span', { class: 'badge-soft', text: money(c.total) }), el('span', { class: 'badge-soft', text: `${c.share}% of spending` }),
          el('span', { class: 'badge-soft', text: `${c.count} transaction${c.count === 1 ? '' : 's'}` }),
          c.change === null ? null : el('span', { class: 'badge-soft', text: `${c.change > 0 ? '▲' : '▼'} ${Math.abs(c.change)}% vs previous` })),
        res.data.length
          ? el('div', { class: 'tx-list' }, res.data.map((t) => txRow(t, (tx) => { m.close(); openTxSheet(tx); })))
          : el('p', { class: 'muted', text: 'No transactions.' }),
        res.total > res.data.length ? el('p', { class: 'muted small mt-2 mb-0', text: `Showing the latest ${res.data.length} of ${res.total}.` }) : null);
    } catch (err) {
      body.replaceChildren(el('div', { class: 'alert-soft error', text: err.message }));
    }
  }

  let loadSeq = 0;
  async function load() {
    const my = ++loadSeq; // quick switching: only the latest response may render
    const isLatest = () => my === loadSeq && ctx.isCurrent();
    destroyAll();
    rangeText.textContent = rangeLabel(state.from, state.to);
    content.replaceChildren(loadingSkeleton());
    let r;
    try {
      r = await api.get('/reports/overview', { from: state.from, to: state.to, today: todayIso() });
    } catch (err) {
      if (isLatest()) content.replaceChildren(emptyState('😵', 'Couldn’t load the report', err.message, el('button', { type: 'button', class: 'btn btn-primary', onClick: load }, 'Retry')));
      return;
    }
    if (!isLatest()) return;
    rangeText.textContent = `${rangeLabel(r.range.from, r.range.to)} · compared with ${rangeLabel(r.previous.from, r.previous.to)}`;
    const mounts = [];
    content.replaceChildren(...[
      r.kpis.count === 0 ? el('div', { class: 'alert-soft info mb-3', role: 'status' }, icon('bi-info-circle'), ` Nothing was logged in ${rangeLabel(r.range.from, r.range.to)}. Pick another period, or tap + to add a transaction.`) : null,
      section('rep-overview', 'Overview', insightsCard(r), ...kpiRow(r), dailyCard(r, mounts), cumulativeCard(r, mounts)),
      section('rep-categories', 'Categories', categoriesCard(r, mounts, drill), budgetsCard(r), methodsCard(r, mounts), incomeCard(r, mounts)),
      section('rep-patterns', 'Spending patterns', weekdayCard(r, mounts), heatmapCard(r, { selected: state.selectedDay, onPick: openDay }), weeklyCard(r), topExpensesCard(r), topNotesCard(r), recurringCard(r)),
      section('rep-trends', 'Trends', trendCard(r, mounts)),
    ].filter(Boolean));
    mounts.forEach((mount) => mount()); // canvases are attached now (charts.js waits for a size)
    watch();
  }
  await load();
  const off = store.on('tx:changed', (e) => { if (e.action !== 'delete-optimistic' && e.action !== 'rollback') load(); });
  return () => { off(); spy?.disconnect(); };
}
