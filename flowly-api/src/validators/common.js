'use strict';
const { z } = require('zod');
const { isValidIsoDate, toIsoDate, addDays } = require('../utils/dates');

/** Positive money amount, at most 2 decimals, up to NUMERIC(12,2). Kept as an exact string. */
const money = z
  .union([z.number(), z.string().trim()])
  .transform((v) => String(v))
  .refine((s) => /^\d{1,10}(\.\d{1,2})?$/.test(s) && Number(s) > 0, {
    message: 'must be greater than 0 with at most 2 decimal places',
  });

const isoDate = z
  .string()
  .trim()
  .refine(isValidIsoDate, { message: 'must be a valid date (YYYY-MM-DD)' });

/** A date not more than one year in the future. */
const notFarFutureDate = isoDate.refine((d) => d <= addDays(toIsoDate(new Date()), 366), {
  message: 'must not be more than a year in the future',
});

const month = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'must be a month in YYYY-MM format');

const id = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const idParams = z.object({ id });

const txType = z.enum(['income', 'expense']);
const method = z.enum(['cash', 'card', 'wallet', 'transfer']);
const note = z
  .string()
  .trim()
  .max(200, 'must be at most 200 characters')
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));

module.exports = { z, money, isoDate, notFarFutureDate, month, id, idParams, txType, method, note };
