// Removes everything the browser tests (frontend/e2e, A-07) created: their users (emails
// e2e-…@shiptrack.test) and the shipments, events, documents, audit entries and keys that belong
// to them. Run before and after `npm run test:e2e`. Refuses any database whose name does not end
// in _test, so it can never touch development or production data.
const { URL } = require('node:url');
const config = require('../src/config/env');
const logger = require('../src/utils/logger');
const { closePool } = require('../src/db/pool');
const { withTransaction } = require('../src/db/transaction');

const E2E_EMAILS = 'e2e-%@shiptrack.test';

async function main() {
  const databaseName = new URL(config.databaseUrl).pathname.slice(1);
  if (!databaseName.endsWith('_test')) {
    throw new Error(`Refusing to reset "${databaseName}": only databases ending in _test`);
  }
  const removed = await withTransaction(async (client) => {
    const { rows } = await client.query('SELECT array_agg(id) AS ids FROM users WHERE email LIKE $1', [E2E_EMAILS]);
    const ids = rows[0].ids ?? [];
    if (ids.length === 0) return { users: 0, shipments: 0 };
    // Events and documents go with their shipment (ON DELETE CASCADE); idempotency keys with the user.
    await client.query(
      'DELETE FROM audit_logs WHERE actor_id = ANY($1) OR (entity_type = $2 AND entity_id = ANY($1))',
      [ids, 'user'],
    );
    const shipments = await client.query('DELETE FROM shipments WHERE created_by = ANY($1)', [ids]);
    // API keys (A-15) point at their creator; events and audit rows that name a key keep it as NULL.
    await client.query('DELETE FROM api_keys WHERE created_by = ANY($1)', [ids]);
    await client.query('DELETE FROM webhook_endpoints WHERE created_by = ANY($1)', [ids]); // A-14, with its queue
    const users = await client.query('DELETE FROM users WHERE id = ANY($1)', [ids]);
    return { users: users.rowCount, shipments: shipments.rowCount };
  });
  logger.info(removed, 'E2E data removed');
}

main()
  .catch((err) => {
    logger.error({ err: { message: err.message } }, 'E2E reset failed');
    process.exitCode = 1;
  })
  .finally(() => closePool());
