'use strict';
/** Thin HTTP layer: read validated input, call a service, shape the HTTP response. */
const transactions = require('../services/transactionService');
const categories = require('../services/categoryService');
const budgets = require('../services/budgetService');
const goals = require('../services/goalService');
const recurring = require('../services/recurringService');
const reports = require('../services/reportService');
const analytics = require('../services/analyticsService');
const debts = require('../services/debtService');

const tx = {
  list: async (req, res) => res.json(await transactions.list(req.userId, req.valid.query)),
  get: async (req, res) => res.json(await transactions.get(req.userId, req.valid.params.id)),
  create: async (req, res) => {
    const created = await transactions.create(req.userId, req.valid.body);
    res.status(201).location(`/api/v1/transactions/${created.id}`).json(created);
  },
  update: async (req, res) => res.json(await transactions.update(req.userId, req.valid.params.id, req.valid.body)),
  remove: async (req, res) => {
    await transactions.remove(req.userId, req.valid.params.id);
    res.status(204).end();
  },
  putReceipt: async (req, res) => {
    await transactions.saveReceipt(req.userId, req.valid.params.id, req.file);
    res.status(204).end();
  },
  getReceipt: async (req, res) => {
    const r = await transactions.getReceipt(req.userId, req.valid.params.id);
    res.set({
      'Content-Type': r.mimeType,
      'Cache-Control': 'private, no-store',
      'Content-Disposition': 'inline',
    });
    res.send(r.data);
  },
  deleteReceipt: async (req, res) => {
    await transactions.removeReceipt(req.userId, req.valid.params.id);
    res.status(204).end();
  },
};

const cat = {
  list: async (req, res) => res.json({ data: await categories.list(req.userId) }),
  create: async (req, res) => res.status(201).json(await categories.create(req.userId, req.valid.body)),
  update: async (req, res) => res.json(await categories.update(req.userId, req.valid.params.id, req.valid.body)),
  remove: async (req, res) => {
    await categories.remove(req.userId, req.valid.params.id);
    res.status(204).end();
  },
};

const budget = {
  list: async (req, res) => res.json({ month: req.valid.query.month, data: await budgets.list(req.userId, req.valid.query.month) }),
  upsert: async (req, res) => {
    const { budget: b, created } = await budgets.upsert(req.userId, req.valid.body);
    res.status(created ? 201 : 200).json(b);
  },
  remove: async (req, res) => {
    await budgets.remove(req.userId, req.valid.params.id);
    res.status(204).end();
  },
};

const goal = {
  list: async (req, res) => res.json({ data: await goals.list(req.userId) }),
  create: async (req, res) => res.status(201).json(await goals.create(req.userId, req.valid.body)),
  update: async (req, res) => res.json(await goals.update(req.userId, req.valid.params.id, req.valid.body)),
  contribute: async (req, res) => res.json(await goals.contribute(req.userId, req.valid.params.id, req.valid.body)),
  get: async (req, res) => res.json(await goals.get(req.userId, req.valid.params.id)),
  contributions: async (req, res) => res.json({ data: await goals.listContributions(req.userId, req.valid.params.id) }),
  addContribution: async (req, res) => res.status(201).json(await goals.addContribution(req.userId, req.valid.params.id, req.valid.body)),
  removeContribution: async (req, res) => {
    const { id, contributionId } = req.valid.params;
    res.json(await goals.removeContribution(req.userId, id, contributionId));
  },
  remove: async (req, res) => {
    await goals.remove(req.userId, req.valid.params.id);
    res.status(204).end();
  },
};

const rec = {
  list: async (req, res) => res.json({ data: await recurring.list(req.userId) }),
  create: async (req, res) => res.status(201).json(await recurring.create(req.userId, req.valid.body)),
  patch: async (req, res) => res.json(await recurring.setActive(req.userId, req.valid.params.id, req.valid.body.active)),
  remove: async (req, res) => {
    await recurring.remove(req.userId, req.valid.params.id);
    res.status(204).end();
  },
};

const report = {
  summary: async (req, res) => res.json(await reports.summary(req.userId, req.valid.query.month)),
  dashboard: async (req, res) => res.json(await reports.dashboard(req.userId, req.valid.query)),
  budget: async (req, res) => res.json(await reports.budgetDetail(req.userId, req.valid.query)),
  overview: async (req, res) => res.json(await analytics.overview(req.userId, req.valid.query)),
  day: async (req, res) => res.json(await analytics.dayDetail(req.userId, req.valid.query)),
  category: async (req, res) => res.json(await reports.categoryDetail(req.userId, req.valid.params.id, req.valid.query.month)),
  exportCsv: async (req, res) => {
    const { month, from, to } = req.valid.query;
    const csv = await reports.exportCsv(req.userId, month, from && to ? { from, to } : null);
    const name = from && to ? `${from}_${to}` : month || 'all';
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="flowly-${name}.csv"`,
      'Cache-Control': 'no-store',
    });
    res.send(`\uFEFF${csv}`); // BOM so Excel opens UTF-8 (emoji, Cyrillic) correctly
  },
};

const debt = {
  list: async (req, res) => res.json({ data: await debts.list(req.userId, req.valid.query) }),
  summary: async (req, res) => res.json(await debts.summary(req.userId)),
  get: async (req, res) => res.json(await debts.get(req.userId, req.valid.params.id)),
  create: async (req, res) => {
    const created = await debts.create(req.userId, req.valid.body);
    res.status(201).location(`/api/v1/debts/${created.id}`).json(created);
  },
  update: async (req, res) => res.json(await debts.update(req.userId, req.valid.params.id, req.valid.body)),
  remove: async (req, res) => {
    await debts.remove(req.userId, req.valid.params.id);
    res.status(204).end();
  },
  addPayment: async (req, res) => res.status(201).json(await debts.addPayment(req.userId, req.valid.params.id, req.valid.body)),
  removePayment: async (req, res) => {
    const { id, paymentId } = req.valid.params;
    res.json(await debts.removePayment(req.userId, id, paymentId));
  },
};

module.exports = { tx, cat, budget, goal, rec, report, debt };
