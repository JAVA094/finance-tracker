'use strict';
const multer = require('multer');
const env = require('../config/env');
const AppError = require('../utils/AppError');

/**
 * Centralised error handler — always returns
 * { error: { code, message, details? } } and never leaks stack traces in production.
 */
module.exports = (err, req, res, _next) => {
  let status = 500;
  let body = { code: 'INTERNAL_ERROR', message: 'Something went wrong' };

  if (err instanceof AppError) {
    status = err.status;
    body = { code: err.code, message: err.message };
    if (err.details) body.details = err.details;
  } else if (err.type === 'entity.too.large') {
    status = 413;
    body = { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' };
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    body = { code: 'INVALID_JSON', message: 'Request body is not valid JSON' };
  } else if (err instanceof multer.MulterError) {
    status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    body = {
      code: err.code === 'LIMIT_FILE_SIZE' ? 'FILE_TOO_LARGE' : 'UPLOAD_ERROR',
      message: err.code === 'LIMIT_FILE_SIZE' ? 'File must be 2 MB or smaller' : err.message,
    };
  } else if (err.code === '23505') {
    status = 409;
    body = { code: 'DUPLICATE', message: 'A record with these values already exists' };
  } else if (err.code === '23503') {
    status = 409;
    body = { code: 'IN_USE', message: 'This record is referenced by other data' };
  } else if (err.code === '23514' || err.code === '22003') {
    status = 400;
    body = { code: 'CONSTRAINT_VIOLATION', message: 'A value is out of the allowed range' };
  }

  if (status >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl}`, env.isProd ? err.message : err);
    if (!env.isProd) body.debug = err.message;
  }

  res.status(status).json({ error: body });
};
