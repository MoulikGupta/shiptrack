// `npm run db:seed:demo -- --count=300 --seed=42` (IMPLEMENTATION.md E-09).
// Adds a demo operator + viewer and N shipments created over the last 60 days with
// believable histories (~60% delivered, ~5% delayed). Never runs in production.
// Each run ADDS shipments; it does not delete existing ones.
const bcrypt = require('bcryptjs');
const config = require('../src/config/env');
const logger = require('../src/utils/logger');
const { closePool } = require('../src/db/pool');
const { withTransaction } = require('../src/db/transaction');
const { HUBS } = require('../src/modules/hubs/hubList');
const { STATUS } = require('../src/modules/shipments/statuses');
const { ROLES } = require('../src/modules/users/roles');
const { addDays, toDateString } = require('../src/utils/dates');
const { buildStatusPath, scheduleEvents, insertShipmentWithEvents } = require('./shipmentHistory');

const DEFAULT_COUNT = 300;
const DEFAULT_SEED = 1;
const MAX_COUNT = 50000;
const DAYS_BACK = 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_WEIGHT_KG = 2000;

const DEMO_USERS = [
  { name: 'Demo Operator', email: 'operator@shiptrack.local', role: ROLES.OPERATOR },
  { name: 'Demo Viewer', email: 'viewer@shiptrack.local', role: ROLES.VIEWER },
];

const CONSIGNEES = [
  'Rajesh Textiles',
  'Sharma Electronics',
  'Green Valley Foods',
  'Patel Pharma',
  'Sunrise Auto Parts',
  'Lakshmi Silks',
  'Metro Hardware',
  'Blue Ocean Exports',
  'Kaveri Agro',
  'Northstar Furniture',
  'Om Sai Traders',
  'Deccan Paper Mills',
  'Himalaya Herbals Depot',
  'City Book House',
  'Royal Ceramics',
];

const DELAY_REASONS = [
  'Awaiting replacement vehicle',
  'Road closure due to heavy rain',
  'Held at state border checkpost',
  'Consignee premises closed',
  'Sorting backlog at hub',
];

// Small deterministic random generator (mulberry32): the same --seed gives the same data.
function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseArgs(argv) {
  const value = (name, fallback) => {
    const arg = argv.find((a) => a.startsWith(`--${name}=`));
    return arg ? Number(arg.split('=')[1]) : fallback;
  };
  const count = value('count', DEFAULT_COUNT);
  const seed = value('seed', DEFAULT_SEED);
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) {
    throw new Error(`--count must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!Number.isInteger(seed)) {
    throw new Error('--seed must be a whole number');
  }
  return { count, seed };
}

// Young shipments are still moving; older ones are mostly delivered.
function pickStatus(ageDays, random) {
  const r = random();
  if (ageDays < 1) return r < 0.6 ? STATUS.CREATED : STATUS.IN_TRANSIT;
  if (ageDays < 4) {
    if (r < 0.1) return STATUS.DELAYED;
    if (r < 0.5) return STATUS.IN_TRANSIT;
    if (r < 0.75) return STATUS.OUT_FOR_DELIVERY;
    return STATUS.DELIVERED;
  }
  // Tuned so the whole set is ~60% delivered and ~5% delayed (E-09).
  if (r < 0.05) return STATUS.DELAYED;
  if (r < 0.25) return STATUS.IN_TRANSIT;
  if (r < 0.35) return STATUS.OUT_FOR_DELIVERY;
  return STATUS.DELIVERED;
}

async function upsertDemoUsers(client) {
  // Demo users share the seeded admin's password (a deliberate simplification for local demos).
  if (!config.seedAdmin.password) {
    throw new Error('SEED_ADMIN_PASSWORD is required (demo users use the same password)');
  }
  const passwordHash = await bcrypt.hash(config.seedAdmin.password, config.bcryptCost);
  for (const user of DEMO_USERS) {
    await client.query(
      `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)
       ON CONFLICT ((lower(email))) DO NOTHING`,
      [user.name, user.email, passwordHash, user.role],
    );
  }
  const { rows } = await client.query(`SELECT id::int AS id FROM users WHERE is_active AND role IN ($1, $2)`, [
    ROLES.ADMIN,
    ROLES.OPERATOR,
  ]);
  return rows.map((row) => row.id);
}

function buildShipment(random, now) {
  const pick = (list) => list[Math.floor(random() * list.length)];
  const origin = pick(HUBS).name;
  let destination = pick(HUBS).name;
  while (destination === origin) destination = pick(HUBS).name;
  let via = pick(HUBS).name;
  while (via === origin || via === destination) via = pick(HUBS).name;

  const createdAt = new Date(now.getTime() - random() * DAYS_BACK * DAY_MS);
  const ageDays = (now.getTime() - createdAt.getTime()) / DAY_MS;
  const status = pickStatus(ageDays, random);
  const createdDay = toDateString(createdAt, config.appTimezone);

  return {
    shipment: {
      origin,
      destination,
      consignee: pick(CONSIGNEES),
      weightKg: Math.round((1 + random() * MAX_WEIGHT_KG) * 100) / 100,
      expectedDeliveryDate: addDays(createdDay, 3 + Math.floor(random() * 4)),
    },
    events: scheduleEvents(
      buildStatusPath(status, { origin, destination, via, delayReason: pick(DELAY_REASONS) }),
      createdAt,
      now,
    ),
  };
}

async function main() {
  if (config.nodeEnv === 'production') {
    throw new Error('The demo seed never runs in production');
  }
  const { count, seed } = parseArgs(process.argv.slice(2));
  const random = createRandom(seed);
  const now = new Date();

  await withTransaction(async (client) => {
    const creatorIds = await upsertDemoUsers(client);
    // Oldest first, so shipment numbers increase with creation time.
    const planned = Array.from({ length: count }, () => buildShipment(random, now)).sort(
      (a, b) => a.events[0].eventTime - b.events[0].eventTime,
    );
    for (const { shipment, events } of planned) {
      const creatorId = creatorIds[Math.floor(random() * creatorIds.length)];
      await insertShipmentWithEvents(client, shipment, events, creatorId);
    }
  });
  logger.info({ count, seed }, 'Demo seed complete');
}

main()
  .catch((err) => {
    logger.error({ err: { message: err.message } }, 'Demo seed failed');
    process.exitCode = 1;
  })
  .finally(() => closePool());
