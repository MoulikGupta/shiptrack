// Express 4 does not catch rejected promises from async handlers.
// Wrapping a handler forwards any thrown error to the error middleware.
const asyncHandler = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

module.exports = asyncHandler;
