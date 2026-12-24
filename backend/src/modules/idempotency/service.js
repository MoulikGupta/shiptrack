// Runs a create at most once per Idempotency-Key (ADVANCED_TRACK A-04).
const { createHash } = require('node:crypto');
const { setInterval } = require('node:timers');
const AppError = require('../../utils/AppError');
const { withTransaction } = require('../../db/transaction');
const { pool } = require('../../db/pool');
const logger = require('../../utils/logger');
const repository = require('./repository');

const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

// JSON with keys in a fixed order, so { a, b } and { b, a } count as the same request.
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function hashRequest(body) {
  return createHash('sha256').update(canonicalJson(body)).digest('hex');
}

/**
 * Runs `work` in one transaction. With a key, the key is claimed in that same transaction:
 * - first time: work runs, its answer is stored with the key, both commit together;
 * - same key and same request again: work does not run; the stored answer comes back (replayed);
 * - same key but a different request: 422, nothing runs.
 * A failed request (any error) rolls back the key too, so the client may retry it with the same key.
 * @param {{ userId: number, key?: string, methodPath: string, body: object, status: number }} request
 * @param {(client) => Promise<object>} work returns the response data
 * @returns {Promise<{ data: object, replayed: boolean }>}
 */
async function runOnce({ userId, key, methodPath, body, status }, work) {
  if (!key) {
    return { data: await withTransaction(work), replayed: false };
  }
  const requestHash = hashRequest(body);
  return withTransaction(async (client) => {
    const reserved = await repository.reserveKey(client, { userId, key, methodPath, requestHash });
    if (!reserved) {
      const stored = await repository.findKey(client, userId, key);
      if (stored.methodPath !== methodPath || stored.requestHash !== requestHash) {
        throw new AppError(
          422,
          'IDEMPOTENCY_KEY_REUSED',
          'This Idempotency-Key was already used for a different request. Send a new key.',
        );
      }
      return { data: stored.responseBody, replayed: true };
    }
    const data = await work(client);
    await repository.saveResponse(client, { userId, key, status, body: data });
    return { data, replayed: false };
  });
}

async function deleteExpiredKeys() {
  try {
    const removed = await repository.deleteExpiredKeys(pool);
    logger.info({ removed }, 'Expired idempotency keys removed');
  } catch (err) {
    // Clean-up is housekeeping: a failure must not stop the API.
    logger.warn({ err }, 'Could not remove expired idempotency keys');
  }
}

/** Removes expired keys now and then once a day. The timer does not keep the process alive. */
function scheduleCleanup() {
  deleteExpiredKeys();
  return setInterval(deleteExpiredKeys, CLEANUP_INTERVAL_MS).unref();
}

module.exports = { runOnce, hashRequest, canonicalJson, deleteExpiredKeys, scheduleCleanup };
