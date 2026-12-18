const config = require('./config/env');
const logger = require('./utils/logger');
const createApp = require('./app');
const { closePool } = require('./db/pool');

const SHUTDOWN_TIMEOUT_MS = 10000;

const server = createApp().listen(config.port, () => {
  logger.info({ port: config.port, env: config.nodeEnv }, 'ShipTrack API listening');
});

// Docker sends SIGTERM on stop: finish in-flight requests, then exit.
function shutdown(signal) {
  logger.info({ signal }, 'Shutting down');
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
  // Do not hang forever if a connection never closes.
  setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
