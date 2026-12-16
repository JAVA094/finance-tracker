// Money and date formatting. Amounts always render with tabular numerals (CSS .num).
import { store } from './state.js';

const CURRENCIES = {
  UZS: { symbol: 'so‘m', decimals: 0, locale: 'ru-RU', suffix: true },
  USD: { symbol: '$', decimals: 2, locale: 'en-US', suffix: false },
  EUR: { symbol: '€', decimals: 2, locale: 'en-US', suffix: false },
};

const currency = () => CURRENCIES[store.get('user')?.currency] || CURRENCIES.UZS;
export const currencyCode = () => store.get('user')?.currency || 'UZS';
export const currencySymbol = () => currency().symbol;

/** 1250000 -> "1 250 000 so‘m" / "$1,250.00" */
export function money(value, { sign = false } = {}) {
  const c = currency();
  const n = Number(value) || 0;
  // UZS shows no tiyin unless the amount actually has cents
  const fd = c.decimals === 0 && Math.round(Math.abs(n) * 100) % 100 !== 0 ? 2 : c.decimals;
  const body = new Intl.NumberFormat(c.locale, { minimumFractionDigits: fd, maximumFractionDigits: fd }).format(Math.abs(n));
  const s = sign ? (n < 0 ? '−' : '+') : n < 0 ? '−' : '';
  return c.suffix ? `${s}${body} ${c.symbol}` : `${s}${c.symbol}${body}`;
}

/** Compact for chart axes: 1.2M, 450K */
export function compact(value) {
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(value) || 0);
}

export const signedTx = (tx) => money(tx.type === 'expense' ? -tx.amount : tx.amount, { sign: true });

// ---- dates (local calendar day, not UTC)
const pad = (n) => String(n).padStart(2, '0');
export const isoLocal = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayIso = () => isoLocal(new Date());
export const currentMonth = () => todayIso().slice(0, 7);
export function addDaysIso(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return isoLocal(new Date(y, m - 1, d + n));
}
export function shiftMonth(month, n) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
const parseIso = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export function monthLabel(month, short = false) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: short ? 'short' : 'long', year: 'numeric' });
}
export function dayLabel(iso) {
  const today = todayIso();
  if (iso === today) return 'Today';
  if (iso === addDaysIso(today, -1)) return 'Yesterday';
  const d = parseIso(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}
/** "2026-12-01" → "Tue, 1 Dec 2026" */
export const fullDate = (iso) => parseIso(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const shortDate = (iso) => parseIso(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export function daysUntil(iso) {
  return Math.round((parseIso(iso) - parseIso(todayIso())) / 86_400_000);
}

export const METHODS = {
  card: { label: 'Card', icon: 'bi-credit-card-2-front', emoji: '💳' },
  cash: { label: 'Cash', icon: 'bi-cash-coin', emoji: '💵' },
  wallet: { label: 'E-wallet', icon: 'bi-phone', emoji: '📱' },
  transfer: { label: 'Transfer', icon: 'bi-arrow-left-right', emoji: '🔁' },
};

export function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Still up';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Short label under an amount: "just now" / "25m ago" / "2h ago" when the entry was logged on
 * its own day within the last 12 h, the clock time ("14:05") otherwise; back-dated entries get
 * a day-based label ("3d ago", "2w ago").
 */
export function timeHint(occurredOn, createdAt, now = new Date()) {
  const created = createdAt ? new Date(createdAt) : null;
  if (created && !Number.isNaN(created.getTime()) && isoLocal(created) === occurredOn) {
    const mins = Math.max(0, Math.round((now - created) / 60_000));
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    if (mins < 12 * 60) return `${Math.floor(mins / 60)}h ago`;
    return created.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  const days = -daysUntil(occurredOn);
  if (days === 0) return 'today';
  if (days < 0) return `in ${-days}d`;
  if (days < 7) return `${days}d ago`;
  if (days < 60) return `${Math.floor(days / 7)}w ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

/** Short method labels used by pills (Wallet instead of E-wallet to keep pills compact). */
export const METHOD_PILL = { cash: 'Cash', card: 'Card', wallet: 'Wallet', transfer: 'Transfer' };
