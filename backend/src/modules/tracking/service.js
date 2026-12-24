// Public tracking (ADVANCED_TRACK A-05): what anyone with the code may see, nothing more.
const AppError = require('../../utils/AppError');
const repository = require('./repository');

// Crockford base32 as in migration 010: 10 characters, no I, L, O or U.
const CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{10}$/;

/**
 * Tidies a typed code: upper case, and the look-alike letters read the Crockford way
 * (O → 0, I and L → 1), so "abc..." or a misread letter still finds the shipment.
 * @returns {string|null} the code, or null when it cannot be a tracking code
 */
function normalizeCode(raw) {
  const code = String(raw).trim().toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1');
  return CODE_PATTERN.test(code) ? code : null;
}

/**
 * Unknown and malformed codes get the same 404, so the answer never tells a guesser
 * whether a code "almost" exists.
 */
async function getPublicTracking(rawCode) {
  const code = normalizeCode(rawCode);
  const shipment = code ? await repository.findByTrackingCode(code) : null;
  if (!shipment) {
    throw new AppError(404, 'NOT_FOUND', 'No shipment found for this tracking code');
  }
  const names = [...new Set([shipment.origin, shipment.destination, ...shipment.events.map((e) => e.location)])];
  return { ...shipment, places: await repository.findPlaces(names) };
}

module.exports = { getPublicTracking, normalizeCode };
