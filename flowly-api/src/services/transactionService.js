'use strict';
const AppError = require('../utils/AppError');
const repo = require('../repositories/transactionRepository');
const receipts = require('../repositories/receiptRepository');
const { assertUsable } = require('./categoryService');
const { syncDue } = require('./recurringService');

async function list(userId, filters) {
  await syncDue(userId);
  const { rows, total } = await repo.list(userId, filters);
  return {
    data: rows,
    page: filters.page,
    limit: filters.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / filters.limit)),
  };
}

async function get(userId, id) {
  const tx = await repo.findById(userId, id);
  if (!tx) throw AppError.notFound('Transaction');
  return tx;
}

async function create(userId, data) {
  await assertUsable(userId, data.categoryId, data.type);
  const id = await repo.create(userId, data);
  return repo.findById(userId, id);
}

const assertNotDebtLinked = (tx) => {
  if (tx.debtId) {
    throw AppError.conflict('DEBT_LINKED', 'This transaction belongs to a debt. Edit or delete it from the Debts tab.');
  }
  if (tx.goalContributionId) {
    throw AppError.conflict('GOAL_LINKED', 'This transaction belongs to a savings goal. Delete the contribution from the Goals tab.');
  }
};

async function update(userId, id, data) {
  assertNotDebtLinked(await get(userId, id));
  await assertUsable(userId, data.categoryId, data.type);
  await repo.update(userId, id, data);
  return repo.findById(userId, id);
}

async function remove(userId, id) {
  assertNotDebtLinked(await get(userId, id));
  if (!(await repo.remove(userId, id))) throw AppError.notFound('Transaction');
}

// ---- receipts ---------------------------------------------------------------

/** Detects the real image type from magic bytes — the client-sent MIME type is not trusted. */
function sniffImage(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

async function saveReceipt(userId, id, file) {
  await get(userId, id);
  if (!file) throw AppError.badRequest('Attach an image in the "receipt" field', undefined, 'FILE_REQUIRED');
  const mimeType = sniffImage(file.buffer);
  if (!mimeType) throw AppError.badRequest('Only JPEG, PNG or WebP images are allowed', undefined, 'UNSUPPORTED_FILE');
  await receipts.upsert(userId, id, { mimeType, data: file.buffer });
}

async function getReceipt(userId, id) {
  const receipt = await receipts.find(userId, id);
  if (!receipt) throw AppError.notFound('Receipt');
  return receipt;
}

async function removeReceipt(userId, id) {
  if (!(await receipts.remove(userId, id))) throw AppError.notFound('Receipt');
}

module.exports = { list, get, create, update, remove, saveReceipt, getReceipt, removeReceipt, sniffImage };
