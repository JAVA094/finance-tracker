'use strict';
const express = require('express');
const multer = require('multer');
const a = require('../utils/asyncHandler');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { idParams } = require('../validators/common');
const s = require('../validators/resources');
const { tx, cat, budget, goal, rec, report, debt } = require('../controllers/resourceControllers');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0 },
});

const id = validate({ params: idParams });

// ---- /transactions
const transactions = express.Router().use(requireAuth);
transactions.get('/', validate({ query: s.transactionQuery }), a(tx.list));
transactions.post('/', validate({ body: s.transactionBody }), a(tx.create));
transactions.get('/:id', id, a(tx.get));
transactions.put('/:id', validate({ params: idParams, body: s.transactionBody }), a(tx.update));
transactions.delete('/:id', id, a(tx.remove));
transactions.put('/:id/receipt', id, upload.single('receipt'), a(tx.putReceipt));
transactions.get('/:id/receipt', id, a(tx.getReceipt));
transactions.delete('/:id/receipt', id, a(tx.deleteReceipt));

// ---- /categories
const categories = express.Router().use(requireAuth);
categories.get('/', a(cat.list));
categories.post('/', validate({ body: s.categoryBody }), a(cat.create));
categories.put('/:id', validate({ params: idParams, body: s.categoryUpdate }), a(cat.update));
categories.delete('/:id', id, a(cat.remove));

// ---- /budgets
const budgets = express.Router().use(requireAuth);
budgets.get('/', validate({ query: s.budgetQuery }), a(budget.list));
budgets.put('/', validate({ body: s.budgetBody }), a(budget.upsert));
budgets.delete('/:id', id, a(budget.remove));

// ---- /goals
const goals = express.Router().use(requireAuth);
goals.get('/', a(goal.list));
goals.post('/', validate({ body: s.goalBody }), a(goal.create));
goals.put('/:id', validate({ params: idParams, body: s.goalBody }), a(goal.update));
goals.patch('/:id/contribute', validate({ params: idParams, body: s.goalContribute }), a(goal.contribute)); // legacy
goals.get('/:id', id, a(goal.get));
goals.get('/:id/contributions', id, a(goal.contributions));
goals.post('/:id/contributions', validate({ params: idParams, body: s.contributionBody }), a(goal.addContribution));
goals.delete('/:id/contributions/:contributionId', validate({ params: s.contributionParams }), a(goal.removeContribution));
goals.delete('/:id', id, a(goal.remove));

// ---- /recurring
const recurring = express.Router().use(requireAuth);
recurring.get('/', a(rec.list));
recurring.post('/', validate({ body: s.recurringBody }), a(rec.create));
recurring.patch('/:id', validate({ params: idParams, body: s.recurringPatch }), a(rec.patch));
recurring.delete('/:id', id, a(rec.remove));

// ---- /reports
const reports = express.Router().use(requireAuth);
reports.get('/summary', validate({ query: s.summaryQuery }), a(report.summary));
reports.get('/dashboard', validate({ query: s.dashboardQuery }), a(report.dashboard));
reports.get('/overview', validate({ query: s.overviewQuery }), a(report.overview));
reports.get('/day', validate({ query: s.dayQuery }), a(report.day));
reports.get('/budget', validate({ query: s.budgetDetailQuery }), a(report.budget));
reports.get('/category/:id', validate({ params: idParams, query: s.categoryDetailQuery }), a(report.category));
reports.get('/export.csv', validate({ query: s.exportQuery }), a(report.exportCsv));

// ---- /debts  (summary BEFORE /:id so "summary" is not parsed as an id)
const debts = express.Router().use(requireAuth);
debts.get('/', validate({ query: s.debtQuery }), a(debt.list));
debts.get('/summary', a(debt.summary));
debts.post('/', validate({ body: s.debtBody }), a(debt.create));
debts.get('/:id', id, a(debt.get));
debts.put('/:id', validate({ params: idParams, body: s.debtBody }), a(debt.update));
debts.delete('/:id', id, a(debt.remove));
debts.post('/:id/payments', validate({ params: idParams, body: s.paymentBody }), a(debt.addPayment));
debts.delete('/:id/payments/:paymentId', validate({ params: s.paymentParams }), a(debt.removePayment));

module.exports = { transactions, categories, budgets, goals, recurring, reports, debts };
