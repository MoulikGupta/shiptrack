const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const { createPublicTrackLimiter } = require('../../middleware/rateLimit');
const controller = require('./controller');

// Every answer, including errors: never cached (a status changes), never indexed by search engines.
function publicHeaders(req, res, next) {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex');
  next();
}

/**
 * Public routes (A-05): no sign-in, reachable by anyone on the internet.
 * A function, so each app gets its own rate-limit counter (like the login limiter).
 */
function createTrackingRoutes() {
  const router = express.Router();
  router.use(publicHeaders, createPublicTrackLimiter());
  router.get('/track/:code', asyncHandler(controller.track));
  return router;
}

module.exports = createTrackingRoutes;
