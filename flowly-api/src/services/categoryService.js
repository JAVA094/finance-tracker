'use strict';
const AppError = require('../utils/AppError');
const repo = require('../repositories/categoryRepository');

const list = (userId) => repo.listByUser(userId);

async function create(userId, data) {
  try {
    return await repo.create(userId, data);
  } catch (err) {
    if (err.code === '23505') throw AppError.conflict('CATEGORY_EXISTS', `You already have a ${data.type} category called "${data.name}"`);
    throw err;
  }
}

async function assertNotSystem(userId, id) {
  const cat = await repo.findById(userId, id);
  if (!cat) throw AppError.notFound('Category');
  if (cat.isSystem) throw AppError.forbidden(`The “${cat.name}” category is managed automatically and can’t be changed`, 'SYSTEM_CATEGORY');
}

async function update(userId, id, data) {
  await assertNotSystem(userId, id);
  try {
    const cat = await repo.update(userId, id, data);
    if (!cat) throw AppError.notFound('Category');
    return cat;
  } catch (err) {
    if (err.code === '23505') throw AppError.conflict('CATEGORY_EXISTS', `A category called "${data.name}" already exists`);
    throw err;
  }
}

async function remove(userId, id) {
  await assertNotSystem(userId, id);
  try {
    const ok = await repo.remove(userId, id);
    if (!ok) throw AppError.notFound('Category');
  } catch (err) {
    if (err.code === '23503') {
      throw AppError.conflict('CATEGORY_IN_USE', 'This category has transactions. Reassign or delete them first.');
    }
    throw err;
  }
}

/** Ensures the category belongs to the user and matches the transaction type. */
async function assertUsable(userId, categoryId, type) {
  const cat = await repo.findById(userId, categoryId);
  if (!cat) throw AppError.notFound('Category');
  if (cat.isSystem) {
    throw AppError.badRequest(`“${cat.name}” is used automatically (Debts / Goals) — pick another category`, [{ field: 'categoryId', issue: 'is reserved' }], 'SYSTEM_CATEGORY');
  }
  if (type && cat.type !== type) {
    throw AppError.badRequest(
      `Category "${cat.name}" is for ${cat.type}, not ${type}`,
      [{ field: 'categoryId', issue: `must be an ${type} category` }],
      'CATEGORY_TYPE_MISMATCH',
    );
  }
  return cat;
}

module.exports = { list, create, update, remove, assertUsable };
