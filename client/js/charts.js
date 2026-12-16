// Chart.js wrappers that read colours from the CSS design tokens (theme-aware).
//
// Lifecycle rules (fix for "charts blank after navigating back"):
//  1. A chart is only created on a canvas that is attached to the document.
//  2. Any chart already bound to that canvas is destroyed first (Chart.getChart).
//  3. If the canvas has no size yet (hidden / display:none / not laid out), creation
//     waits for a ResizeObserver to report a real size instead of drawing at 0×0.
//  4. Every instance is tracked so the router can destroy them all on navigation.
import { money, compact } from './format.js';
import { prefersReducedMotion } from './ui.js';

const live = new Set();
const pending = new Set(); // ResizeObservers waiting for a canvas to get a size
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function base() {
  const Chart = window.Chart;
  Chart.defaults.font.family = css('--font-body') || 'Inter, system-ui';
  Chart.defaults.color = css('--muted');
  Chart.defaults.borderColor = css('--border');
  // Mutate the defaults instead of replacing the object (replacing it drops
  // Chart.js's internal animation config, e.g. the no-animation resize transition).
  Chart.defaults.animation.duration = prefersReducedMotion() ? 0 : 700;
  Chart.defaults.animation.easing = 'easeOutQuart';
  return Chart;
}

const tooltip = () => ({
  backgroundColor: css('--surface-2'),
  titleColor: css('--text'),
  bodyColor: css('--text'),
  borderColor: css('--border-strong'),
  borderWidth: 1,
  padding: 10,
  cornerRadius: 12,
  displayColors: true,
  boxPadding: 4,
});

function create(canvas, config) {
  if (!canvas.isConnected) return null;
  window.Chart.getChart(canvas)?.destroy();
  const Chart = base();
  config.options = {
    responsive: true,
    resizeDelay: 50,
    transitions: { resize: { animation: { duration: 0 } } },
    ...config.options,
  };
  const chart = new Chart(canvas, config);
  live.add(chart);
  return chart;
}

/** Creates the chart now, or as soon as its canvas is attached and has a non-zero size. */
function make(canvas, config) {
  const box = canvas.parentElement;
  if (canvas.isConnected && box && box.clientWidth > 0 && box.clientHeight > 0) return create(canvas, config);
  const ro = new ResizeObserver(() => {
    if (!canvas.isConnected || !box || box.clientWidth === 0 || box.clientHeight === 0) return;
    ro.disconnect();
    pending.delete(ro);
    create(canvas, config);
  });
  if (box) ro.observe(box);
  pending.add(ro);
  return null;
}

/** Destroys every chart (and cancels waiting ones). Called by the router on every navigation. */
export function destroyAll() {
  pending.forEach((ro) => ro.disconnect());
  pending.clear();
  live.forEach((c) => c.destroy());
  live.clear();
}

/** Destroys the charts inside one element (used when a modal/sheet closes). */
export function destroyWithin(root) {
  root.querySelectorAll('canvas').forEach((c) => {
    const chart = window.Chart.getChart(c);
    if (chart) {
      chart.destroy();
      live.delete(chart);
    }
  });
}

export function donut(canvas, { labels, values, colors, onClick }) {
  return make(canvas, {
    type: 'doughnut',
    data: { labels, datasets: [{ data: values, backgroundColor: colors, borderColor: css('--surface'), borderWidth: 3, hoverOffset: 6, borderRadius: 6 }] },
    options: {
      cutout: '70%',
      maintainAspectRatio: false,
      onClick: onClick ? (_e, items) => items[0] && onClick(items[0].index) : undefined,
      onHover: onClick ? (e, items) => { e.native.target.style.cursor = items.length ? 'pointer' : 'default'; } : undefined,
      plugins: {
        legend: { display: false },
        tooltip: {
          ...tooltip(),
          callbacks: {
            label: (ctx) => {
              const sum = ctx.dataset.data.reduce((a, b) => a + (Number(b) || 0), 0);
              const share = sum > 0 ? Math.round((ctx.parsed / sum) * 1000) / 10 : 0;
              return ` ${ctx.label}: ${money(ctx.parsed)} (${share}%)`;
            },
          },
        },
      },
    },
  });
}

export function trendLine(canvas, { labels, income, expense }) {
  const inc = css('--income');
  const exp = css('--expense');
  // Gradient fill is computed from the real chart area at draw time (works at any size).
  const fill = (hex) => (ctx) => {
    const { chart } = ctx;
    if (!chart.chartArea) return `${hex}22`;
    const g = chart.ctx.createLinearGradient(0, chart.chartArea.top, 0, chart.chartArea.bottom);
    g.addColorStop(0, `${hex}55`);
    g.addColorStop(1, `${hex}00`);
    return g;
  };
  return make(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label: 'Income', data: income, borderColor: inc, backgroundColor: fill(inc), fill: true, tension: 0.4, pointRadius: 3, pointBackgroundColor: inc, borderWidth: 2.5 },
        { label: 'Expense', data: expense, borderColor: exp, backgroundColor: fill(exp), fill: true, tension: 0.4, pointRadius: 3, pointBackgroundColor: exp, borderWidth: 2.5 },
      ],
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top', align: 'end', labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, boxHeight: 8, color: css('--muted') } },
        tooltip: { ...tooltip(), callbacks: { label: (c) => ` ${c.dataset.label}: ${money(c.parsed.y)}` } },
      },
      scales: {
        x: { grid: { display: false } },
        y: { beginAtZero: true, grid: { color: css('--border') }, border: { display: false }, ticks: { callback: (v) => compact(v), maxTicksLimit: 5 } },
      },
    },
  });
}

/** Grouped income/expense bars. `titles` (optional) are full tooltip titles per bar. */
export function barChart(canvas, { labels, income, expense, titles }) {
  return make(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Income', data: income, backgroundColor: css('--income'), borderRadius: 6, maxBarThickness: 14, minBarLength: 0 },
        { label: 'Expense', data: expense, backgroundColor: css('--expense'), borderRadius: 6, maxBarThickness: 14, minBarLength: 0 },
      ],
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top', align: 'end', labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, boxHeight: 8, color: css('--muted') } },
        tooltip: {
          ...tooltip(),
          callbacks: {
            title: (items) => (titles ? titles[items[0].dataIndex] : items[0].label),
            label: (c) => ` ${c.dataset.label}: ${money(c.parsed.y)}`,
          },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 10 } },
        y: { beginAtZero: true, grid: { color: css('--border') }, border: { display: false }, ticks: { callback: (v) => compact(v), maxTicksLimit: 5 } },
      },
    },
  });
}

/** Test hook: number of live chart instances (used by the e2e check). */
export const liveCount = () => live.size;

const legendTop = () => ({ position: 'top', align: 'end', labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, boxHeight: 8, color: css('--muted') } });
const moneyY = () => ({ beginAtZero: true, grid: { color: css('--border') }, border: { display: false }, ticks: { callback: (v) => compact(v), maxTicksLimit: 5 } });

/** Cumulative spending: this period (solid) vs the previous one (dashed), one money axis. */
export function cumulativeLine(canvas, { labels, current, previous, titles, prevTitles }) {
  const exp = css('--expense');
  const muted = css('--muted');
  return make(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label: 'This period', data: current, borderColor: exp, backgroundColor: `${exp}22`, fill: 'origin', tension: 0.25, pointRadius: 0, pointHoverRadius: 5, borderWidth: 2.5, spanGaps: false },
        { label: 'Previous period', data: previous, borderColor: muted, borderDash: [6, 5], fill: false, tension: 0.25, pointRadius: 0, pointHoverRadius: 4, borderWidth: 2 },
      ],
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: legendTop(),
        tooltip: {
          ...tooltip(),
          callbacks: {
            title: (items) => `Day ${items[0].dataIndex + 1}`,
            label: (c) => {
              const t = c.datasetIndex === 0 ? titles?.[c.dataIndex] : prevTitles?.[c.dataIndex];
              return c.parsed.y === null ? null : ` ${c.dataset.label}${t ? ` (${t})` : ''}: ${money(c.parsed.y)}`;
            },
          },
        },
      },
      scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 8 } }, y: moneyY() },
    },
  });
}

/** One series of bars (e.g. spending per weekday). `highlight` = index drawn in the accent colour. */
export function simpleBars(canvas, { labels, values, label = 'Spent', titles, highlight = -1, horizontal = false }) {
  const base = css('--primary');
  const hot = css('--expense');
  return make(canvas, {
    type: 'bar',
    data: { labels, datasets: [{ label, data: values, backgroundColor: values.map((_, i) => (i === highlight ? hot : base)), borderRadius: 6, maxBarThickness: 34 }] },
    options: {
      indexAxis: horizontal ? 'y' : 'x',
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { ...tooltip(), callbacks: { title: (items) => (titles ? titles[items[0].dataIndex] : items[0].label), label: (c) => ` ${label}: ${money(horizontal ? c.parsed.x : c.parsed.y)}` } },
      },
      scales: horizontal
        ? { y: { grid: { display: false } }, x: moneyY() }
        : { x: { grid: { display: false }, ticks: { maxRotation: 0 } }, y: moneyY() },
    },
  });
}

/** Stacked bars, one stack per label (e.g. income sources per month). */
export function stackedBars(canvas, { labels, series }) {
  const surface = css('--surface');
  return make(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: series.map((s) => ({ label: s.label, data: s.values, backgroundColor: s.color, borderColor: surface, borderWidth: { top: 2 }, borderSkipped: 'bottom', borderRadius: 4, maxBarThickness: 30 })),
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: legendTop(), tooltip: { ...tooltip(), callbacks: { label: (c) => ` ${c.dataset.label}: ${money(c.parsed.y)}` } } },
      scales: { x: { stacked: true, grid: { display: false } }, y: { ...moneyY(), stacked: true } },
    },
  });
}

/** 12-month trend: income + expense bars and a net line, all on the SAME money axis. */
export function trendCombo(canvas, { labels, income, expense, net, titles }) {
  const primary = css('--primary-text');
  return make(canvas, {
    data: {
      labels,
      datasets: [
        { type: 'line', label: 'Net', data: net, borderColor: primary, backgroundColor: primary, tension: 0.3, pointRadius: 3, pointHoverRadius: 5, borderWidth: 2, order: 0 },
        { type: 'bar', label: 'Income', data: income, backgroundColor: css('--income'), borderRadius: 5, maxBarThickness: 16, order: 1 },
        { type: 'bar', label: 'Expense', data: expense, backgroundColor: css('--expense'), borderRadius: 5, maxBarThickness: 16, order: 1 },
      ],
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: legendTop(),
        tooltip: { ...tooltip(), callbacks: { title: (items) => (titles ? titles[items[0].dataIndex] : items[0].label), label: (c) => ` ${c.dataset.label}: ${money(c.parsed.y)}` } },
      },
      scales: {
        x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } },
        y: { ...moneyY(), beginAtZero: false, grace: '5%' },
      },
    },
  });
}

/** Tiny SVG sparkline (no Chart.js instance: cheap enough for every table row). */
export function sparkline(values, { width = 72, height = 24, color = 'currentColor', label } = {}) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('class', 'sparkline');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label || `Trend: ${values.map((v) => compact(v)).join(', ')}`);
  const max = Math.max(...values, 0);
  const pad = 3;
  const step = values.length > 1 ? (width - pad * 2) / (values.length - 1) : 0;
  const pts = values.map((v, i) => [pad + i * step, height - pad - (max > 0 ? (v / max) * (height - pad * 2) : 0)]);
  const line = document.createElementNS(NS, 'polyline');
  line.setAttribute('points', pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' '));
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', color);
  line.setAttribute('stroke-width', '2');
  line.setAttribute('stroke-linecap', 'round');
  line.setAttribute('stroke-linejoin', 'round');
  const last = pts[pts.length - 1];
  const dot = document.createElementNS(NS, 'circle');
  dot.setAttribute('cx', last[0]);
  dot.setAttribute('cy', last[1]);
  dot.setAttribute('r', '2.5');
  dot.setAttribute('fill', color);
  svg.append(line, dot);
  return svg;
}
