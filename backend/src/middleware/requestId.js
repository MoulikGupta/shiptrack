const { randomUUID } = require('node:crypto');

const HEADER = 'X-Request-Id';
const MAX_LENGTH = 100;

// Reuse the caller's request id (e.g. from Nginx) or create one, so a single
// request can be traced through logs and matched to an error response.
function requestId(req, res, next) {
  const incoming = req.get(HEADER);
  const isUsable = typeof incoming === 'string' && incoming.length > 0 && incoming.length <= MAX_LENGTH;
  req.id = isUsable ? incoming : randomUUID();
  res.set(HEADER, req.id);
  next();
}

module.exports = requestId;
