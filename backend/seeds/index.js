// `npm run db:seed` — hubs + first admin. Idempotent: run it as often as you like.
const config = require('../src/config/env');
const logger = require('../src/utils/logger');
const { closePool } = require('../src/db/pool');
const { withTransaction } = require('../src/db/transaction');
const { seedHubs } = require('./hubs');
const { seedAdmin } = require('./admin');

async function main() {
  // One transaction: if the admin step fails, no half-seeded database is left behind.
  const result = await withTransaction(async (client) => ({
    hubsInserted: await seedHubs(client),
    adminCreated: await seedAdmin(client, config.seedAdmin, config.bcryptCost),
  }));
  logger.info(result, 'Seed complete');
}

main()
  .catch((err) => {
    logger.error({ err: { message: err.message } }, 'Seed failed');
    process.exitCode = 1;
  })
  .finally(() => closePool());
