'use strict';

/**
 * Escapes one CSV cell (RFC 4180) and neutralises spreadsheet formula injection
 * (cells starting with = + - @ tab or CR are prefixed with an apostrophe).
 */
function csvCell(value, { text = false } = {}) {
  if (value === null || value === undefined) return '';
  let s = String(value);
  if (text && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

/**
 * @param {Array<object>} rows
 * @param {Array<{key:string, header:string, text?:boolean}>} columns
 */
function toCsv(rows, columns) {
  const head = columns.map((c) => csvCell(c.header)).join(',');
  const body = rows.map((r) => columns.map((c) => csvCell(r[c.key], { text: c.text })).join(','));
  return [head, ...body].join('\r\n') + '\r\n';
}

module.exports = { csvCell, toCsv };
