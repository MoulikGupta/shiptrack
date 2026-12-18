// Runs several statements as one unit: either all of them are saved or none.
// Example: creating a shipment also inserts its first event (F-04).
const { pool } = require('./pool');
const logger = require('../utils/logger');

/**
 * @param {(client: import('pg').PoolClient) => Promise<T>} work
 *   gets a client that is inside the transaction; use client.query, not pool.query.
 * @returns {Promise<T>} whatever work returns, after COMMIT
 * @template T
 */
async function withTransaction(work) {
  const client = await pool.connect();
  let connectionBroken = false;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      // The connection itself failed; do not give it back to the pool.
      connectionBroken = true;
      logger.error({ err: rollbackErr }, 'Rollback failed');
    }
    throw err;
  } finally {
    // Always return the client, otherwise the pool slowly runs out of connections.
    // release(true) closes a broken connection instead of reusing it.
    client.release(connectionBroken);
  }
}

module.exports = { withTransaction };
