// The outbox worker (A-14): every few seconds, claim due deliveries and send them. Runs inside the API
// process (started by server.js, not by the tests); several API containers can run it side by side
// because claiming uses FOR UPDATE SKIP LOCKED.
const { setInterval, clearInterval } = require('node:timers');
const logger = require('../../utils/logger');
const repository = require('./repository');
const { sendWebhook, TIMEOUT_MS } = require('./sender');

const POLL_MS = 5000;
const BATCH_SIZE = 10;
const MAX_ATTEMPTS = 8; // then the delivery is "dead" (shown as failed; an admin can redeliver)
const FIRST_RETRY_SECONDS = 30;
// Long enough that a row is never claimed again while its request (at most TIMEOUT_MS) is running.
const LEASE_SECONDS = Math.ceil((TIMEOUT_MS * 4) / 1000);
const MAX_ERROR_LENGTH = 500;

/** Seconds before the next try after `attempts` failures: 30 s, 1 min, 2, 4 … 32 min; null = give up. */
function retryDelaySeconds(attempts) {
  return attempts >= MAX_ATTEMPTS ? null : FIRST_RETRY_SECONDS * 2 ** (attempts - 1);
}

/** The JSON the receiver gets. `id` is the delivery id, the same on every retry (receivers dedupe on it). */
function buildBody({ id, eventType, createdAt, payload }) {
  return JSON.stringify({ id: String(id), type: eventType, createdAt, data: payload });
}

async function deliver(row, send) {
  const attempt = row.attempts + 1;
  const started = Date.now();
  let statusCode = null;
  let error = null;
  if (!row.endpointActive) {
    error = 'Endpoint is turned off';
  } else {
    try {
      ({ statusCode } = await send({
        url: row.url,
        secret: row.secret,
        body: buildBody(row),
        deliveryId: row.id,
        eventType: row.eventType,
      }));
      if (statusCode < 200 || statusCode >= 300) error = `Receiver answered HTTP ${statusCode}`;
    } catch (failure) {
      error = String(failure.message).slice(0, MAX_ERROR_LENGTH);
    }
  }
  await repository.recordAttempt({ outboxId: row.id, attempt, statusCode, error, durationMs: Date.now() - started });
  if (error) await repository.markFailed(row.id, attempt, error, retryDelaySeconds(attempt));
  else await repository.markDelivered(row.id, attempt);
  return !error;
}

/**
 * One round: claim and send what is due. `send` is a parameter so tests can stand in for the network.
 * @returns {Promise<{ claimed: number, delivered: number }>}
 */
async function runOnce({ send = sendWebhook } = {}) {
  const rows = await repository.claimDue(BATCH_SIZE, LEASE_SECONDS);
  const results = await Promise.all(rows.map((row) => deliver(row, send)));
  return { claimed: rows.length, delivered: results.filter(Boolean).length };
}

let timer = null;
let running = false;

function start() {
  if (timer) return;
  timer = setInterval(async () => {
    if (running) return; // a slow round is still going: skip this tick
    running = true;
    try {
      await runOnce();
    } catch (err) {
      logger.warn({ err }, 'Webhook round failed');
    } finally {
      running = false;
    }
  }, POLL_MS);
  timer.unref();
}

function stop() {
  clearInterval(timer);
  timer = null;
}

module.exports = { runOnce, start, stop, retryDelaySeconds, buildBody, MAX_ATTEMPTS };
