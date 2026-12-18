// One shared connection pool for the whole API (ARCHITECTURE.md §4.2).
// Opening a new connection per request is slow; the pool keeps up to
// POOL_MAX connections open and hands them out as queries arrive.
const { Pool } = require('pg');
const config = require('../config/env');
const logger = require('../utils/logger');

const POOL_MAX = 10;

const pool = new Pool({
  connectionString: config.databaseUrl,
  max: POOL_MAX,
  // RDS needs TLS (DATABASE_SSL=true); the local database does not.
  ssl: config.databaseSsl ? { rejectUnauthorized: true } : false,
});

// An idle connection can break (e.g. the database restarts). Without this
// listener that error would crash the whole process.
pool.on('error', (err) => {
  logger.error({ err }, 'Idle database connection failed');
});

// Run one parameterised statement: query('SELECT ... WHERE id = $1', [id]).
function query(text, params) {
  return pool.query(text, params);
}

// Called on shutdown so open connections are closed cleanly.
function closePool() {
  return pool.end();
}

module.exports = { pool, query, closePool };
