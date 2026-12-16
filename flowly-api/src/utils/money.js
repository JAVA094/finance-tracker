'use strict';

/** Rounds to 2 decimals using integer cents to avoid float drift. */
function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

/** Budget usage percentage (0..∞), rounded to 1 decimal. */
function budgetPercent(spent, limit) {
  const l = Number(limit);
  if (!l || l <= 0) return 0;
  return Math.round((Number(spent) / l) * 1000) / 10;
}

/** Budget status: ok (<80%), warning (80–99.9%), over (>=100%). */
function budgetStatus(percent) {
  if (percent >= 100) return 'over';
  if (percent >= 80) return 'warning';
  return 'ok';
}

module.exports = { round2, budgetPercent, budgetStatus };
