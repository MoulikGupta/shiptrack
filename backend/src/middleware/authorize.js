// authorize('admin', 'operator') lets only those roles through (IMPLEMENTATION.md §3).
// Must run after authenticate, which sets req.user.
const AppError = require('../utils/AppError');

function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError(403, 'FORBIDDEN', 'You do not have permission to do this'));
    }
    return next();
  };
}

module.exports = authorize;
