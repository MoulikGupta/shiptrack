// Signed, short-lived download links (E-04, owner decision 2026-12-21). Works like an S3 presigned
// URL: the link itself proves the right to download, so the browser can open it without a token,
// and it stops working after 5 minutes. When S3 arrives, only this file and storage/ change.
const crypto = require('node:crypto');
const config = require('../../config/env');

const LINK_LIFETIME_SECONDS = 5 * 60;

// A key of its own, derived from JWT_SECRET, so a link signature can never double as a login token.
const signingKey = crypto
  .createHmac('sha256', config.jwtSecret)
  .update('shiptrack document download links v1')
  .digest();

function sign(documentId, expires) {
  return crypto.createHmac('sha256', signingKey).update(`${documentId}:${expires}`).digest('hex');
}

/** @returns {{ url: string, expiresAt: string }} a link valid for 5 minutes */
function createDownloadLink(documentId, now = Date.now()) {
  const expires = Math.floor(now / 1000) + LINK_LIFETIME_SECONDS;
  return {
    url: `/api/documents/${documentId}/file?expires=${expires}&signature=${sign(documentId, expires)}`,
    expiresAt: new Date(expires * 1000).toISOString(),
  };
}

/** True only if the signature was made by this server for this document and time, and is not expired. */
function isValidDownloadLink(documentId, expires, signature, now = Date.now()) {
  if (expires * 1000 < now) {
    return false;
  }
  const expected = Buffer.from(sign(documentId, expires), 'hex');
  const given = Buffer.from(signature, 'hex');
  // Constant-time comparison, so response timing does not reveal how much of a guess was right.
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

module.exports = { createDownloadLink, isValidDownloadLink, LINK_LIFETIME_SECONDS };
