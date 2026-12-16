'use strict';

const pad = (n) => String(n).padStart(2, '0');

/** Formats a Date as YYYY-MM-DD using its UTC calendar day. */
function toIsoDate(date) {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** "2026-12" -> { start: "2026-12-01", next: "2027-01-01" } */
function monthRange(month) {
  const [y, m] = month.split('-').map(Number);
  const start = `${y}-${pad(m)}-01`;
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`;
  return { start, next };
}

/** Month string for a date string or Date: "2026-12-15" -> "2026-12". */
function monthOf(date) {
  const iso = typeof date === 'string' ? date : toIsoDate(date);
  return iso.slice(0, 7);
}

/** Adds whole days to an ISO date string (UTC-safe). */
function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return toIsoDate(d);
}

/** Shifts a "YYYY-MM" month by n months. */
function shiftMonth(month, n) {
  const [y, m] = month.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && toIsoDate(d) === value;
}

module.exports = { toIsoDate, monthRange, monthOf, addDays, shiftMonth, isValidIsoDate };

/** Adds n months to an ISO date, clamping to the month's last day (Jan 31 + 1 → Feb 28/29). */
function addMonthsClamped(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = total % 12; // 0-based
  const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${pad(nm + 1)}-${pad(Math.min(d, lastDay))}`;
}

/** Next run date of a recurring rule after `runs` occurrences. */
function recurrenceDate(startDate, frequency, runs) {
  return frequency === 'weekly' ? addDays(startDate, 7 * runs) : addMonthsClamped(startDate, runs);
}

/**
 * Consecutive days with at least one logged transaction, counting back from today.
 * If nothing is logged today yet, the streak is still alive from yesterday.
 * @param {string[]} datesDesc distinct ISO dates, newest first
 */
function computeStreak(datesDesc, today) {
  const set = new Set(datesDesc);
  let cursor = set.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (set.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

module.exports.addMonthsClamped = addMonthsClamped;
module.exports.recurrenceDate = recurrenceDate;
module.exports.computeStreak = computeStreak;

/** Number of days in a "YYYY-MM" month. */
function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Where "today" sits inside a month: days elapsed (including today) and days left (including today).
 * Past month → all elapsed, 0 left. Future month → 0 elapsed, all left.
 */
function monthProgress(month, today) {
  const total = daysInMonth(month);
  const current = today.slice(0, 7);
  if (current > month) return { total, elapsed: total, left: 0, isCurrent: false };
  if (current < month) return { total, elapsed: 0, left: total, isCurrent: false };
  const day = Number(today.slice(8, 10));
  return { total, elapsed: day, left: total - day + 1, isCurrent: true };
}

module.exports.daysInMonth = daysInMonth;
module.exports.monthProgress = monthProgress;
