'use strict';
const { z, money, isoDate, notFarFutureDate, month, id, txType, method, note } = require('./common');


// ---- transactions
const transactionBody = z.object({
  type: txType,
  amount: money,
  categoryId: id,
  method: method.default('card'),
  note,
  occurredOn: notFarFutureDate,
});

const SORTS = ['date_desc', 'date_asc', 'amount_desc', 'amount_asc'];
const transactionQuery = z
  .object({
    type: txType.optional(),
    categoryId: id.optional(),
    method: method.optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    q: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    sort: z.enum(SORTS).default('date_desc'),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { message: 'from must be before to', path: ['from'] });

// ---- categories
const categoryBody = z.object({
  name: z.string().trim().min(1, 'is required').max(40),
  emoji: z.string().trim().min(1, 'is required').max(8),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'must be a hex colour like #7C5CFF'),
  type: txType,
});
const categoryUpdate = categoryBody.omit({ type: true });

// ---- budgets
const budgetQuery = z.object({ month });
const budgetBody = z.object({ categoryId: id, month, limitAmount: money });

// ---- goals
const goalBody = z.object({
  title: z.string().trim().min(1, 'is required').max(80),
  targetAmount: money,
  deadline: isoDate.optional().nullable().transform((v) => v || null),
});
const goalContribute = z.object({
  amount: money,
  action: z.enum(['add', 'withdraw']).default('add'),
});

const contributionBody = z.object({
  type: z.enum(['deposit', 'withdraw']),
  amount: money,
  note,
  occurredOn: notFarFutureDate.default(() => new Date().toISOString().slice(0, 10)),
  recordInBalance: z.boolean().default(false), // spec: balance checkbox is OFF by default
});
const contributionParams = z.object({ id, contributionId: id });

// ---- recurring
const recurringBody = z.object({
  type: txType,
  amount: money,
  categoryId: id,
  method: method.default('card'),
  note,
  frequency: z.enum(['weekly', 'monthly']),
  startDate: notFarFutureDate,
});
const recurringPatch = z.object({ active: z.boolean() });

// ---- debts
const toDate = () => new Date().toISOString().slice(0, 10);
const debtBody = z
  .object({
    personName: z.string().trim().min(1, 'is required').max(60, 'must be at most 60 characters'),
    direction: z.enum(['lent', 'borrowed']),
    amount: money,
    note,
    givenOn: notFarFutureDate.default(toDate),
    dueDate: isoDate.optional().nullable().transform((v) => v || null),
    recordInBalance: z.boolean().default(true),
  })
  .refine((v) => !v.dueDate || v.dueDate >= v.givenOn, { message: 'must be on or after the date given', path: ['dueDate'] });
const debtQuery = z.object({
  status: z.enum(['open', 'settled']).optional(),
  direction: z.enum(['lent', 'borrowed']).optional(),
});
const paymentBody = z.object({
  amount: money,
  paidOn: notFarFutureDate.default(toDate),
  note,
  recordInBalance: z.boolean().default(true),
});
const paymentParams = z.object({ id, paymentId: id });

// ---- reports
const summaryQuery = z.object({ month });
const exportQuery = z
  .object({ month: month.optional(), from: isoDate.optional(), to: isoDate.optional() })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { message: 'must be on or after from', path: ['to'] })
  .refine((v) => Boolean(v.from) === Boolean(v.to), { message: 'from and to must be given together', path: ['to'] });
const dashboardQuery = z.object({ month: month.optional(), today: isoDate.optional() });
const budgetDetailQuery = dashboardQuery;
const categoryDetailQuery = z.object({ month });
/** Reports overview: inclusive [from, to], at most 24 months (731 days) to keep queries light. */
const MAX_RANGE_DAYS = 731;
const overviewQuery = z
  .object({ from: isoDate, to: isoDate, today: isoDate.optional() })
  .refine((v) => v.from <= v.to, { message: 'must be on or after from', path: ['to'] })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < MAX_RANGE_DAYS, { message: 'range must be at most 24 months', path: ['to'] });

/** IANA time zone name ("Asia/Tashkent", "UTC") that both Intl and PostgreSQL understand. */
const timeZone = z
  .string()
  .trim()
  .max(64)
  .regex(/^(UTC|[A-Za-z]+(?:\/[A-Za-z0-9_+-]+){1,2})$/, 'must be an IANA time zone like Asia/Tashkent')
  .refine((tz) => {
    try {
      Intl.DateTimeFormat('en', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, { message: 'must be a known time zone' });
/** One day of the Spending calendar. Future dates are rejected by the service (needs "today"). */
const dayQuery = z.object({ date: isoDate, today: isoDate.optional(), tz: timeZone.default('UTC') });

module.exports = {
  transactionBody,
  transactionQuery,
  categoryBody,
  categoryUpdate,
  budgetQuery,
  budgetBody,
  goalBody,
  goalContribute,
  contributionBody,
  contributionParams,
  recurringBody,
  recurringPatch,
  summaryQuery,
  exportQuery,
  dashboardQuery,
  budgetDetailQuery,
  categoryDetailQuery,
  overviewQuery,
  dayQuery,
  SORTS,
  debtBody,
  debtQuery,
  paymentBody,
  paymentParams,
};
