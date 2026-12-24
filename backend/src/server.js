const config = require('./config/env');
const logger = require('./utils/logger');
const createApp = require('./app');
const { closePool } = require('./db/pool');
const idempotency = require('./modules/idempotency/service');
const liveUpdates = require('./modules/realtime/hub');
const webhookWorker = require('./modules/webhooks/worker');

const SHUTDOWN_TIMEOUT_MS = 10000;

const server = createApp().listen(config.port, () => {
  logger.info({ port: config.port, env: config.nodeEnv }, 'ShipTrack API listening');
});

// Idempotency keys last 24 hours (A-04): remove old ones at start-up and once a day.
idempotency.scheduleCleanup();

// Outbound webhooks (A-14): deliver what the outbox holds, every few seconds.
webhookWorker.start();

// Docker sends SIGTERM on stop: finish in-flight requests, then exit.
function shutdown(signal) {
  logger.info({ signal }, 'Shutting down');
  webhookWorker.stop();
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
  // Open event streams never end by themselves; close them so server.close can finish.
  liveUpdates.stop().catch((err) => logger.warn({ err }, 'Could not stop live updates'));
  // Do not hang forever if a connection never closes.
  setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
