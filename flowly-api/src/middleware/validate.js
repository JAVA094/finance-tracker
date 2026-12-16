'use strict';
const AppError = require('../utils/AppError');

function toDetails(error) {
  return error.issues.map((i) => ({
    field: i.path.join('.') || '(root)',
    issue: i.message,
  }));
}

/**
 * validate({ body, query, params }) — parses each part with its Zod schema and
 * stores the cleaned values in req.valid. Unknown keys are stripped.
 */
function validate(schemas) {
  return (req, _res, next) => {
    req.valid = {};
    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part] ?? {});
      if (!result.success) {
        return next(
          AppError.badRequest('Request validation failed', toDetails(result.error), 'VALIDATION_ERROR'),
        );
      }
      req.valid[part] = result.data;
    }
    return next();
  };
}

module.exports = { validate, toDetails };
