const AppError = require('../utils/AppError');

const PARTS = ['params', 'query', 'body'];

// validate({ body, query, params }) checks each part with its Zod schema and
// replaces it with the parsed value (trimmed strings, numbers from query strings...).
// All problems from all parts are reported together as 400 VALIDATION_ERROR.
function validate(schemas) {
  return (req, res, next) => {
    const details = [];

    for (const part of PARTS) {
      if (!schemas[part]) {
        continue;
      }
      const result = schemas[part].safeParse(req[part] ?? {});
      if (result.success) {
        req[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          details.push({ field: issue.path.join('.') || part, message: issue.message });
        }
      }
    }

    if (details.length > 0) {
      return next(new AppError(400, 'VALIDATION_ERROR', details[0].message, details));
    }
    return next();
  };
}

module.exports = validate;
