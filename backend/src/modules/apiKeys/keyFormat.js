// The key itself (A-15): stk_<prefix>_<secret>.
// - prefix: 8 hex characters, stored in clear, used to find the row and to show which key is which;
// - secret: 32 random bytes (256 bits) in base64url, never stored. Only SHA-256 of the whole key is kept.
// A fast hash is right here (unlike passwords): the secret is random and long, so it cannot be guessed.
const crypto = require('node:crypto');

const KEY_PATTERN = /^stk_([0-9a-f]{8})_([A-Za-z0-9_-]{43})$/;

function hashKey(key) {
  return crypto.createHash('sha256').update(key).digest('hex');
}

/** @returns {{ key: string, prefix: string, hash: string }} */
function generateKey() {
  const prefix = crypto.randomBytes(4).toString('hex');
  const key = `stk_${prefix}_${crypto.randomBytes(32).toString('base64url')}`;
  return { key, prefix, hash: hashKey(key) };
}

/** The prefix of a well-formed key, or null. */
function readPrefix(key) {
  const match = typeof key === 'string' ? KEY_PATTERN.exec(key) : null;
  return match ? match[1] : null;
}

/** Constant-time comparison of the presented key with the stored hash. */
function matchesHash(key, storedHash) {
  const presented = Buffer.from(hashKey(key), 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  return presented.length === stored.length && crypto.timingSafeEqual(presented, stored);
}

module.exports = { generateKey, readPrefix, matchesHash, hashKey };
