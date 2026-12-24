// Performance evidence for IMPLEMENTATION.md §9 ("GET /api/shipments < 500 ms with 10,000 shipments")
// and task T2.12. Read-only: it only runs SELECTs and EXPLAIN on them.
//
// Usage (against a throwaway database filled by `npm run db:seed:demo -- --count=10000`):
//   DATABASE_URL=postgres://.../db LOG_LEVEL=silent node scripts/explainQueries.js > report.md
//
// How it works: it calls the real repository functions, records the exact SQL + parameters they send
// to PostgreSQL, then runs EXPLAIN (ANALYZE, BUFFERS) on each recorded statement. Separately it times
// real HTTP requests (authentication included) through the Express app with Supertest.
const { performance } = require('node:perf_hooks');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const config = require('../src/config/env');
const { pool, closePool } = require('../src/db/pool');
const shipmentsRepository = require('../src/modules/shipments/repository');
const dashboardRepository = require('../src/modules/dashboard/repository');
const insightsRepository = require('../src/modules/insights/repository');
const createApp = require('../src/app');

const RUNS = 20;
const LIST_DEFAULTS = { page: 1, pageSize: 20, sortBy: 'createdAt', sortDir: 'desc' };

if (config.nodeEnv === 'production') {
  throw new Error('Refusing to run against production');
}

// Record the statements the repository sends while `recording` is on, without changing what it does.
const runQuery = pool.query.bind(pool);
let recording = false;
let recorded = [];
pool.query = (text, params) => {
  if (recording) recorded.push({ text, params });
  return runQuery(text, params);
};

// "Today" and "7 days ago" as calendar dates in APP_TIMEZONE, like the UI's "Last 7 days".
function isoDateDaysAgo(days) {
  const date = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: config.appTimezone }).format(date);
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const ms = (value) => `${value.toFixed(1)} ms`;

async function explain({ text, params }) {
  const { rows } = await runQuery(`EXPLAIN (ANALYZE, BUFFERS) ${text}`, params);
  return rows.map((row) => row['QUERY PLAN']).join('\n');
}

async function main() {
  const counts = (
    await runQuery(
      `SELECT (SELECT count(*) FROM shipments)::int AS shipments, (SELECT count(*) FROM shipment_events)::int AS events`,
    )
  ).rows[0];
  const sampleId = (await runQuery('SELECT id::int AS id FROM shipments ORDER BY id DESC LIMIT 1')).rows[0].id;
  const admin = (
    await runQuery("SELECT id::int AS id FROM users WHERE role = 'admin' AND is_active ORDER BY id LIMIT 1")
  ).rows[0];
  const token = jwt.sign({ role: 'admin' }, config.jwtSecret, {
    algorithm: 'HS256',
    subject: String(admin.id),
    expiresIn: '10m',
  });
  const from = isoDateDaysAgo(6);
  const to = isoDateDaysAgo(0);

  // [label, repository call, HTTP path or null]
  const cases = [
    [
      'List: default (newest first, page 1)',
      () => shipmentsRepository.listShipments(LIST_DEFAULTS, config.appTimezone),
      '/api/shipments',
    ],
    [
      'List: search "raj"',
      () => shipmentsRepository.listShipments({ ...LIST_DEFAULTS, q: 'raj' }, config.appTimezone),
      '/api/shipments?q=raj',
    ],
    [
      'List: status = delayed',
      () => shipmentsRepository.listShipments({ ...LIST_DEFAULTS, status: 'delayed' }, config.appTimezone),
      '/api/shipments?status=delayed',
    ],
    [
      'List: last 7 days',
      () => shipmentsRepository.listShipments({ ...LIST_DEFAULTS, from, to }, config.appTimezone),
      `/api/shipments?from=${from}&to=${to}`,
    ],
    [
      'List: sort by ETA ascending',
      () =>
        shipmentsRepository.listShipments(
          { ...LIST_DEFAULTS, sortBy: 'expectedDeliveryDate', sortDir: 'asc' },
          config.appTimezone,
        ),
      '/api/shipments?sortBy=expectedDeliveryDate&sortDir=asc',
    ],
    [
      'List: last page (page 500)',
      () => shipmentsRepository.listShipments({ ...LIST_DEFAULTS, page: 500 }, config.appTimezone),
      '/api/shipments?page=500',
    ],
    [
      'Detail: shipment + events',
      async () => {
        await shipmentsRepository.findShipmentById(sampleId);
        await shipmentsRepository.findEventsByShipmentId(sampleId);
      },
      `/api/shipments/${sampleId}`,
    ],
    [
      'Dashboard summary (5 queries)',
      async () => {
        await dashboardRepository.countByStatus();
        await dashboardRepository.deliveriesPerDay(config.appTimezone);
        await dashboardRepository.delayedShipments();
        await dashboardRepository.recentEvents();
        await dashboardRepository.hubLoad();
      },
      '/api/dashboard/summary',
    ],
    [
      'Insights, last 90 days (4 queries, A-09)',
      async () => {
        const insightsFrom = isoDateDaysAgo(89);
        await insightsRepository.onTimeCounts(config.appTimezone, insightsFrom, to);
        await insightsRepository.laneTransitTimes(config.appTimezone, insightsFrom, to);
        await insightsRepository.hubDwellTimes(config.appTimezone, insightsFrom, to);
        await insightsRepository.weeklyDelays(config.appTimezone, insightsFrom, to);
      },
      '/api/insights',
    ],
  ];

  const app = createApp();
  const out = [];
  out.push(
    `Data: ${counts.shipments.toLocaleString('en-IN')} shipments, ${counts.events.toLocaleString('en-IN')} events. PostgreSQL ${(await runQuery('SHOW server_version')).rows[0].server_version}. ${RUNS} runs per timing after one warm-up; times are median / max.`,
    '',
  );
  out.push('| Case | Database time | HTTP time (API incl. auth) |', '|---|---|---|');
  const plans = [];

  for (const [label, call, path] of cases) {
    // One recorded call gives the exact statements to EXPLAIN; it also warms the cache.
    recorded = [];
    recording = true;
    await call();
    recording = false;
    const statements = recorded;

    const dbTimes = [];
    for (let i = 0; i < RUNS; i += 1) {
      const start = performance.now();
      await call();
      dbTimes.push(performance.now() - start);
    }

    const httpTimes = [];
    await request(app).get(path).set('Authorization', `Bearer ${token}`);
    for (let i = 0; i < RUNS; i += 1) {
      const start = performance.now();
      const res = await request(app).get(path).set('Authorization', `Bearer ${token}`);
      httpTimes.push(performance.now() - start);
      if (res.status !== 200) throw new Error(`${path} returned ${res.status}`);
    }
    out.push(
      `| ${label} | ${ms(median(dbTimes))} / ${ms(Math.max(...dbTimes))} | ${ms(median(httpTimes))} / ${ms(Math.max(...httpTimes))} |`,
    );

    for (const [index, statement] of statements.entries()) {
      plans.push(
        `### ${label} (${index + 1} of ${statements.length})`,
        '',
        '```sql',
        statement.text.replace(/\s+/g, ' ').trim(),
        `-- params: ${JSON.stringify(statement.params ?? [])}`,
        '```',
        '',
        '```',
        await explain(statement),
        '```',
        '',
      );
    }
  }

  process.stdout.write(`${out.join('\n')}\n\n## Query plans (EXPLAIN (ANALYZE, BUFFERS))\n\n${plans.join('\n')}`);
}

main()
  .catch((error) => {
    process.exitCode = 1;
    process.stderr.write(`${error.stack}\n`);
  })
  .finally(() => closePool());
