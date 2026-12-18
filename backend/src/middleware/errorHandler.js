const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

// The single place that turns errors into HTTP responses, so every failure
// has the same shape: { error: { code, message, details?, requestId } }.
// eslint-disable-next-line no-unused-vars -- Express needs all four arguments to treat this as an error handler.
function errorHandler(err, req, res, next) {
  // Body that is not valid JSON (thrown by express.json()).
  if (err.type === 'entity.parse.failed') {
    err = new AppError(400, 'VALIDATION_ERROR', 'Request body is not valid JSON');
  }
  // Body over the 100 kb limit (express.json()); without this it would become a 500.
  if (err.type === 'entity.too.large') {
    err = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  }

  if (!(err instanceof AppError)) {
    // Unexpected bug: log the details, but never send the stack trace to the client.
    logger.error({ err, requestId: req.id }, 'Unhandled error');
    err = new AppError(500, 'INTERNAL_ERROR', 'Something went wrong');
  }

  const body = { code: err.code, message: err.message, requestId: req.id };
  if (err.details) {
    body.details = err.details;
  }

  res.status(err.status).json({ error: body });
}

module.exports = errorHandler;
