'use strict';
const UNITS = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };

/** Parses "15m", "7d", "3600s", "1h" into milliseconds. */
function parseDuration(value) {
  const match = /^(\d+)\s*([smhd])$/.exec(String(value).trim());
  if (!match) throw new Error(`Invalid duration: "${value}" (use e.g. 15m, 7d)`);
  return Number(match[1]) * UNITS[match[2]];
}

module.exports = { parseDuration };
