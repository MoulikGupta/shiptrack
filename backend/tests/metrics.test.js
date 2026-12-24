// Prometheus metrics (ADVANCED_TRACK A-08): /metrics content, route labels, business counters and
// the internal-address lock.
const { EventEmitter } = require('node:events');
const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const metrics = require('../src/modules/metrics/metrics');
const { measureRequests, routeLabel } = require('../src/modules/metrics/middleware');
const { isInternalAddress } = require('../src/modules/metrics/routes');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const createdIds = [];
let operator;

beforeAll(async () => {
  await seedHubs(pool);
  operator = await createTestUser('operator');
});

afterAll(async () => {
  await query('DELETE FROM shipments WHERE id = ANY($1::bigint[])', [createdIds]);
  await deleteTestUsers();
  await closePool();
});

const as = (user, req) => req.set('Authorization', user.authHeader);
/** Current value of a counter for one label set (0 when never counted). */
async function counterValue(counter, labels) {
  const { values } = await counter.get();
  const match = values.find((value) => Object.entries(labels).every(([key, v]) => value.labels[key] === v));
  return match?.value ?? 0;
}

describe('GET /metrics', () => {
  it('answers a local scraper in Prometheus text format with HTTP, database and Node metrics', async () => {
    await request(app).get('/api/health'); // at least one timed request

    const res = await request(app).get('/metrics');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/plain;.*version=0\.0\.4/); // Express adds charset=utf-8
    for (const name of [
      'http_request_duration_seconds_bucket',
      'http_requests_in_flight',
      'db_pool_connections{state="idle"}',
      'live_streams_open',
      'process_cpu_user_seconds_total',
      'nodejs_eventloop_lag_seconds',
    ]) {
      expect(res.text).toContain(name);
    }
  });

  it('labels requests by route pattern, not by the real URL', async () => {
    const shipment = await as(operator, request(app).post('/api/shipments')).send({
      origin: 'Delhi',
      destination: 'Mumbai',
      consignee: 'Metrics Co',
      weightKg: 2,
    });
    createdIds.push(shipment.body.data.id);
    await as(operator, request(app).get(`/api/shipments/${shipment.body.data.id}`));
    await request(app).get('/api/no-such-route');

    const text = (await request(app).get('/metrics')).text;

    expect(text).toMatch(
      /http_request_duration_seconds_count\{method="GET",route="\/api\/shipments\/:id",status="200"\} \d+/,
    );
    expect(text).toMatch(/route="unmatched",status="404"/);
    expect(text).not.toContain(`/api/shipments/${shipment.body.data.id}"`);
  });
});

describe('business counters', () => {
  it('counts created shipments and added events once, also when a request is replayed', async () => {
    const createdBefore = await counterValue(metrics.shipmentsCreated, { source: 'single' });
    const transitBefore = await counterValue(metrics.eventsAdded, { status: 'in_transit' });
    const key = '0f5e2a6c-3b1d-4c8e-9a7f-2d4b6c8e0a13';
    const create = () =>
      as(operator, request(app).post('/api/shipments'))
        .set('Idempotency-Key', key)
        .send({ origin: 'Delhi', destination: 'Mumbai', consignee: 'Counter Co', weightKg: 1 });

    const first = await create();
    const replay = await create();
    createdIds.push(first.body.data.id);
    await as(operator, request(app).post(`/api/shipments/${first.body.data.id}/events`)).send({
      status: 'in_transit',
      location: 'Jaipur',
    });
    await as(operator, request(app).post(`/api/shipments/${first.body.data.id}/events`)).send({
      status: 'created',
      location: 'Jaipur',
    }); // refused (400): not counted

    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(await counterValue(metrics.shipmentsCreated, { source: 'single' })).toBe(createdBefore + 1);
    expect(await counterValue(metrics.eventsAdded, { status: 'in_transit' })).toBe(transitBefore + 1);
  });
});

describe('internal-address lock', () => {
  it.each([
    ['127.0.0.1', true],
    ['::1', true],
    ['::ffff:127.0.0.1', true],
    ['10.0.3.7', true],
    ['172.18.0.5', true],
    ['192.168.1.20', true],
    ['fd12:3456::1', true],
    ['172.32.0.1', false],
    ['8.8.8.8', false],
    ['::ffff:203.0.113.9', false],
    ['2001:db8::1', false],
    ['', false],
  ])('treats %s as internal: %s', (address, expected) => {
    expect(isInternalAddress(address)).toBe(expected);
  });
});

describe('request timing middleware', () => {
  function fakeExchange(path) {
    const res = new EventEmitter();
    res.statusCode = 200;
    return { req: { path, method: 'GET', baseUrl: '', route: undefined }, res };
  }

  it('leaves live update streams out (they stay open for hours)', async () => {
    const before = (await metrics.httpInFlight.get()).values[0].value;
    const { req, res } = fakeExchange('/api/stream');
    const next = jest.fn();

    measureRequests(req, res, next);

    expect(next).toHaveBeenCalled();
    expect((await metrics.httpInFlight.get()).values[0].value).toBe(before);
  });

  it('builds the label from the router base and the route path', () => {
    expect(routeLabel({ baseUrl: '/api/shipments', route: { path: '/:id' } })).toBe('/api/shipments/:id');
    expect(routeLabel({ baseUrl: '/api/shipments', route: { path: '/' } })).toBe('/api/shipments');
    expect(routeLabel({ baseUrl: '', route: undefined })).toBe('unmatched');
  });
});
