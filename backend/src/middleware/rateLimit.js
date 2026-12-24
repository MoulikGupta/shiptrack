// Limits failed sign-in attempts (IMPLEMENTATION.md E-08, §10.7): 10 per 15 minutes per IP + email,
// so one attacker cannot keep guessing one account's password.
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const AppError = require('../utils/AppError');

const LOGIN_WINDOW_MINUTES = 15;
const LOGIN_MAX_ATTEMPTS = 10;
const MS_PER_MINUTE = 60 * 1000;

/**
 * A new limiter (with its own in-memory counter) for each app instance.
 * In-memory is fine for one API container; several containers would need a shared store.
 */
function createLoginLimiter() {
  return rateLimit({
    windowMs: LOGIN_WINDOW_MINUTES * MS_PER_MINUTE,
    limit: LOGIN_MAX_ATTEMPTS,
    // RateLimit-* and Retry-After headers tell well-behaved clients when to try again.
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Only failed attempts (4xx/5xx) count: a person signing in and out to switch roles is not guessing.
    skipSuccessfulRequests: true,
    // ipKeyGenerator groups IPv6 addresses by /56, so changing the last bits does not reset the count.
    keyGenerator: (req) => {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      return `${ipKeyGenerator(req.ip)}|${email}`;
    },
    // Same error shape as everything else (ARCHITECTURE.md §6.1).
    handler: (req, res, next) => {
      next(
        new AppError(429, 'RATE_LIMITED', `Too many sign-in attempts. Try again in ${LOGIN_WINDOW_MINUTES} minutes.`),
      );
    },
  });
}

// Public tracking page (A-05): 30 lookups per minute per IP is plenty for a person and makes
// guessing codes (≈10^15 of them) hopeless.
const TRACK_WINDOW_MS = MS_PER_MINUTE;
const TRACK_MAX_REQUESTS = 30;

function createPublicTrackLimiter() {
  return rateLimit({
    windowMs: TRACK_WINDOW_MS,
    limit: TRACK_MAX_REQUESTS,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
    handler: (req, res, next) => {
      next(new AppError(429, 'RATE_LIMITED', 'Too many tracking requests. Try again in a minute.'));
    },
  });
}

// Partner API (A-15): 60 requests per minute per key, so one partner's runaway script cannot crowd out
// the others or the people using the app. Runs after the key check, so req.apiKey is set.
const PARTNER_WINDOW_MS = MS_PER_MINUTE;
const PARTNER_MAX_REQUESTS = 60;

function createPartnerLimiter() {
  return rateLimit({
    windowMs: PARTNER_WINDOW_MS,
    limit: PARTNER_MAX_REQUESTS,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `api-key:${req.apiKey.id}`,
    handler: (req, res, next) => {
      next(new AppError(429, 'RATE_LIMITED', 'Too many requests for this API key. Try again in a minute.'));
    },
  });
}

module.exports = {
  createLoginLimiter,
  LOGIN_MAX_ATTEMPTS,
  createPublicTrackLimiter,
  TRACK_MAX_REQUESTS,
  createPartnerLimiter,
  PARTNER_MAX_REQUESTS,
};
