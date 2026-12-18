// An error we expect and know how to describe to the client
// (bad input, not found, forbidden, ...). Anything that is NOT an AppError
// is treated as a bug and becomes a generic 500.
class AppError extends Error {
  /**
   * @param {number} status HTTP status code
   * @param {string} code machine-readable code, e.g. 'VALIDATION_ERROR' (ARCHITECTURE.md §6.1)
   * @param {string} message human-readable message
   * @param {Array<{field: string, message: string}>} [details] per-field problems
   */
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

module.exports = AppError;
