const AppError = require('../../utils/AppError');

const HEADER = 'Idempotency-Key';
// The frontend sends crypto.randomUUID(); other clients must send a UUID too (A-04).
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Middleware: reads the optional Idempotency-Key header into req.idempotencyKey (lower case).
 * A header that is present but not a UUID is a 400, so a typo is not silently ignored.
 */
function readIdempotencyKey(req, res, next) {
  const key = req.get(HEADER);
  if (key === undefined) {
    next();
    return;
  }
  if (!UUID_PATTERN.test(key)) {
    const message = `${HEADER} must be a UUID`;
    next(new AppError(400, 'VALIDATION_ERROR', message, [{ field: HEADER, message }]));
    return;
  }
  req.idempotencyKey = key.toLowerCase();
  next();
}

module.exports = { readIdempotencyKey, HEADER };
