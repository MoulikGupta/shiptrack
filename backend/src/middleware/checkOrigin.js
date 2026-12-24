// CSRF guard (A-11). The refresh cookie is sent by the browser on its own, so a request that changes
// something must come from our own pages. Browsers add an Origin header to every POST/PUT/PATCH/DELETE;
// it must name this server's host. Requests without Origin (curl, Postman, server-to-server) carry no
// browser cookie by accident and are allowed. The other layers: SameSite=Lax cookie, JSON-only bodies.
const { URL } = require('node:url');
const AppError = require('../utils/AppError');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function originHost(origin) {
  try {
    return new URL(origin).host;
  } catch {
    return null; // "null" (sandboxed page) or garbage
  }
}

function checkOrigin(req, res, next) {
  const origin = req.get('origin');
  if (SAFE_METHODS.has(req.method) || origin === undefined) {
    next();
    return;
  }
  // Same origin: the page's host (behind the Vite proxy or Nginx) is the Host header we receive.
  if (originHost(origin) === req.get('host')) {
    next();
    return;
  }
  next(new AppError(403, 'FORBIDDEN', 'Requests from other sites are not allowed'));
}

module.exports = checkOrigin;
