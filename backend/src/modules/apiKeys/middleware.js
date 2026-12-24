// X-API-Key authentication for the partner API (A-15). Only /api/partner uses it; every other route
// still needs a signed-in person, so a key can never reach an endpoint that was not opened to keys.
const AppError = require('../../utils/AppError');
const asyncHandler = require('../../utils/asyncHandler');
const service = require('./service');

const API_KEY_HEADER = 'x-api-key';

/**
 * Puts the key on req.apiKey and a stand-in user on req.user, so the shared controllers and services
 * work unchanged: changes are recorded as the key's creator, plus apiKeyId (events and audit log),
 * and live updates name the key.
 */
const authenticateApiKey = asyncHandler(async (req, res, next) => {
  const presented = req.get(API_KEY_HEADER);
  if (!presented) throw new AppError(401, 'UNAUTHENTICATED', 'Send an API key in the X-API-Key header');
  const key = await service.authenticateKey(presented);
  req.apiKey = { id: key.id, name: key.name, scopes: key.scopes };
  req.user = { id: key.userId, name: `${key.name} (API key)`, email: null, role: null, apiKeyId: key.id };
  next();
});

/** 403 unless the key has the scope. */
function requireScope(scope) {
  return (req, res, next) => {
    if (!req.apiKey?.scopes.includes(scope)) {
      next(new AppError(403, 'FORBIDDEN', `This API key does not have the ${scope} scope`));
      return;
    }
    next();
  };
}

module.exports = { authenticateApiKey, requireScope, API_KEY_HEADER };
