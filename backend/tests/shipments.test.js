// Shipments API against the real test database (T2.6–T2.8).
// beforeAll builds a known set of 25 shipments, so every expectation below can be
// worked out from the FIXTURES list. Only this test file writes to the shipments table.
const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
const { STATUS, STATUS_VALUES } = require('../src/modules/shipments/statuses');
const { HUBS } = require('../src/modules/hubs/hubList');
const { addDays, todayString } = require('../src/utils/dates');
const config = require('../src/config/env');
const { seedHubs } = require('../seeds/hubs');
const { buildStatusPath, scheduleEvents, insertShipmentWithEvents } = require('../seeds/shipmentHistory');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const api = request.agent(app); // every request below is sent as a signed-in operator
const HOUR_MS = 60 * 60 * 1000;
const FIXTURE_COUNT = 25;
const OLD_SHIPMENT_TIME = new Date('2025-03-10T20:00:00Z'); // = 11 Mar 2025, 01:30 in Asia/Kolkata
const CLOSED_HUB = 'Test closed hub';

let operator;
const ids = []; // ids[i] = id of fixture i

// Fixture i: status cycles through all five, newest first (i = 0 is the newest),
// every third has no ETA, two have special consignee names, the last one is old.
function fixture(i, now) {
  const hubName = (offset) => HUBS[(i + offset) % HUBS.length].name;
  const consignees = { 0: 'Rajesh Textiles', 1: '50%_Off Traders' };
  return {
    status: STATUS_VALUES[i % STATUS_VALUES.length],
    shipment: {
      origin: hubName(0),
      destination: hubName(1),
      consignee: consignees[i] ?? `Consignee ${String(i).padStart(2, '0')}`,
      weightKg: 10 + i,
      expectedDeliveryDate: i % 3 === 0 ? null : addDays(todayString(config.appTimezone), i),
    },
    via: hubName(5),
    createdAt: i === FIXTURE_COUNT - 1 ? OLD_SHIPMENT_TIME : new Date(now.getTime() - (i + 1) * HOUR_MS),
  };
}

beforeAll(async () => {
  await seedHubs(pool);
  await query('INSERT INTO hubs (name, lat, lng, is_active) VALUES ($1, 0, 0, false) ON CONFLICT DO NOTHING', [
    CLOSED_HUB,
  ]);
  await query('DELETE FROM shipments'); // test database only (config refuses anything not named *_test)
  operator = await createTestUser('operator');
  api.set('Authorization', operator.authHeader);

  const now = new Date();
  for (let i = 0; i < FIXTURE_COUNT; i += 1) {
    const { status, shipment, via, createdAt } = fixture(i, now);
    const path = buildStatusPath(status, { ...shipment, via, delayReason: 'Truck breakdown' });
    ids.push(await insertShipmentWithEvents(pool, shipment, scheduleEvents(path, createdAt, now), operator.user.id));
  }
});

afterAll(async () => {
  await query('DELETE FROM shipments'); // events go too (ON DELETE CASCADE)
  await query('DELETE FROM hubs WHERE name = $1', [CLOSED_HUB]);
  await deleteTestUsers();
  await closePool();
});

const validShipment = () => ({
  origin: 'Bengaluru',
  destination: 'Jaipur',
  consignee: 'Test Consignee Pvt Ltd',
  weightKg: 12.5,
});

const listIds = (res) => res.body.data.map((s) => s.id);

describe('GET /api/shipments', () => {
  it('returns the first page with meta, newest first by default', async () => {
    const res = await api.get('/api/shipments');

    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 1, pageSize: 20, total: 25, totalPages: 2 });
    expect(listIds(res)).toEqual(ids.slice(0, 20));
  });

  it('returns shipments with the final API field names and types', async () => {
    const res = await api.get('/api/shipments?pageSize=1');
    const shipment = res.body.data[0];

    expect(Object.keys(shipment).sort()).toEqual(
      [
        'atRisk', // A-16 list badge
        'consignee',
        'createdAt',
        'createdBy',
        'currentLocation',
        'destination',
        'expectedDeliveryDate',
        'id',
        'origin',
        'shipmentNo',
        'status',
        'updatedAt',
        'version',
        'trackingCode',
        'weightKg',
      ].sort(),
    );
    expect(shipment).toMatchObject({ consignee: 'Rajesh Textiles', weightKg: 10, expectedDeliveryDate: null });
    expect(shipment.shipmentNo).toMatch(/^SHP-\d+$/);
    expect(shipment.createdBy).toEqual({ id: operator.user.id, name: operator.user.name });
  });

  it('filters by status', async () => {
    const res = await api.get('/api/shipments?status=delayed');

    expect(res.body.meta.total).toBe(5);
    expect(res.body.data.every((s) => s.status === 'delayed')).toBe(true);
  });

  it('searches number and consignee case-insensitively', async () => {
    const third = (await api.get(`/api/shipments/${ids[3]}`)).body.data;

    const byConsignee = await api.get('/api/shipments?q=rajesh');
    const byNumber = await api.get(`/api/shipments?q=${third.shipmentNo.toLowerCase()}`);

    expect(listIds(byConsignee)).toEqual([ids[0]]);
    expect(listIds(byNumber)).toEqual([ids[3]]);
  });

  it('treats % and _ in the search text as plain characters', async () => {
    const percent = await api.get('/api/shipments?q=%25');
    const underscore = await api.get('/api/shipments?q=_');

    expect(listIds(percent)).toEqual([ids[1]]);
    expect(listIds(underscore)).toEqual([ids[1]]);
  });

  it('combines search and status filters', async () => {
    const res = await api.get('/api/shipments?q=Consignee&status=created');

    // created = every 5th fixture (0, 5, 10, 15, 20); fixture 0 is "Rajesh Textiles".
    expect(listIds(res)).toEqual([ids[5], ids[10], ids[15], ids[20]]);
  });

  it('sorts by status in lifecycle order, not alphabetically', async () => {
    const res = await api.get('/api/shipments?sortBy=status&sortDir=asc&pageSize=100');

    const statuses = [...new Set(res.body.data.map((s) => s.status))];
    expect(statuses).toEqual(['created', 'in_transit', 'out_for_delivery', 'delivered', 'delayed']);
  });

  it('sorts by shipment number numerically', async () => {
    const res = await api.get('/api/shipments?sortBy=shipmentNo&sortDir=asc&pageSize=100');

    const numbers = res.body.data.map((s) => Number(s.shipmentNo.slice(4)));
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
  });

  it('sorts ETA with delivered first, then by date, shipments without a date last', async () => {
    const res = await api.get('/api/shipments?sortBy=expectedDeliveryDate&sortDir=asc&pageSize=100');
    const rows = res.body.data;

    expect(rows.slice(0, 5).every((s) => s.status === STATUS.DELIVERED)).toBe(true);
    const rest = rows.slice(5);
    const dated = rest.filter((s) => s.expectedDeliveryDate);
    expect(rest.slice(0, dated.length)).toEqual(dated);
    expect(dated.map((s) => s.expectedDeliveryDate)).toEqual(dated.map((s) => s.expectedDeliveryDate).sort());
  });

  it('returns an empty page with correct meta beyond the last page', async () => {
    const res = await api.get('/api/shipments?page=5');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta).toEqual({ page: 5, pageSize: 20, total: 25, totalPages: 2 });
  });

  it('filters by calendar day in APP_TIMEZONE, both ends inclusive', async () => {
    const indiaDay = await api.get('/api/shipments?from=2025-03-11&to=2025-03-11');
    const utcDay = await api.get('/api/shipments?from=2025-03-10&to=2025-03-10');

    expect(listIds(indiaDay)).toEqual([ids[24]]);
    expect(utcDay.body.meta.total).toBe(0);
  });

  it.each([
    ['unknown status', 'status=lost', 'status'],
    ['page 0', 'page=0', 'page'],
    ['page size over 100', 'pageSize=101', 'pageSize'],
    ['unknown sort field', 'sortBy=password', 'sortBy'],
    ['impossible date', 'from=2026-02-30', 'from'],
    ['from after to', 'from=2026-12-10&to=2026-12-01', 'from'],
  ])('rejects %s with 400', async (_label, queryString, field) => {
    const res = await api.get(`/api/shipments?${queryString}`);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });
});

describe('GET /api/shipments/:id', () => {
  it('returns the shipment with its timeline, newest event first', async () => {
    const res = await api.get(`/api/shipments/${ids[2]}`); // fixture 2 = out_for_delivery

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(ids[2]);
    expect(res.body.data.events.map((e) => e.status)).toEqual([
      'out_for_delivery',
      'in_transit',
      'in_transit',
      'created',
    ]);
    expect(Object.keys(res.body.data.events[0]).sort()).toEqual([
      'apiKey', // A-15: the partner key that posted it, or null
      'createdBy',
      'eventTime',
      'id',
      'location',
      'recipientName',
      'remarks',
      'status',
    ]);
    expect(res.body.data.currentLocation).toBe(res.body.data.events[0].location);
  });

  it('gives delayed shipments a reason in the latest event', async () => {
    const res = await api.get(`/api/shipments/${ids[4]}`); // fixture 4 = delayed

    expect(res.body.data.events[0]).toMatchObject({ status: 'delayed', remarks: 'Truck breakdown' });
  });

  it('returns 404 for an unknown id', async () => {
    const res = await api.get('/api/shipments/999999999');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('returns 400 for a non-numeric id', async () => {
    const res = await api.get('/api/shipments/abc');

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('id');
  });
});

describe('POST /api/shipments', () => {
  it('creates a shipment with status created and one timeline event', async () => {
    const res = await api
      .post('/api/shipments')
      .send({ ...validShipment(), expectedDeliveryDate: addDays(todayString(config.appTimezone), 3) });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      status: 'created',
      origin: 'Bengaluru',
      currentLocation: 'Bengaluru',
      weightKg: 12.5,
      createdBy: { id: operator.user.id, name: operator.user.name },
    });
    expect(res.body.data.shipmentNo).toMatch(/^SHP-\d+$/);
    expect(res.body.data.events).toHaveLength(1);
    expect(res.body.data.events[0]).toMatchObject({ status: 'created', location: 'Bengaluru', remarks: null });

    const detail = await api.get(`/api/shipments/${res.body.data.id}`);
    expect(detail.body.data).toEqual(res.body.data);
  });

  it('gives each new shipment a unique, increasing number', async () => {
    const first = await api.post('/api/shipments').send(validShipment());
    const second = await api.post('/api/shipments').send(validShipment());

    const number = (res) => Number(res.body.data.shipmentNo.replace('SHP-', ''));
    expect(number(second)).toBeGreaterThan(number(first));
  });

  it('trims the consignee name', async () => {
    const res = await api.post('/api/shipments').send({ ...validShipment(), consignee: '  Padded Co  ' });

    expect(res.body.data.consignee).toBe('Padded Co');
  });

  it('rejects a city that is not a hub', async () => {
    const res = await api.post('/api/shipments').send({ ...validShipment(), origin: 'Bangalore' });

    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([{ field: 'origin', message: 'Origin "Bangalore" is not a known hub' }]);
  });

  it('rejects a hub that is no longer active', async () => {
    const res = await api.post('/api/shipments').send({ ...validShipment(), destination: CLOSED_HUB });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('destination');
  });

  it('rejects the same origin and destination', async () => {
    const res = await api.post('/api/shipments').send({ ...validShipment(), destination: 'Bengaluru' });

    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Destination must differ from origin');
  });

  it.each([
    ['zero', 0],
    ['negative', -5],
    ['text', 'abc'],
    ['numeric string', '1e3'],
    ['three decimals', 1.234],
    ['over the limit', 100001],
  ])('rejects weight that is %s', async (_label, weightKg) => {
    const res = await api.post('/api/shipments').send({ ...validShipment(), weightKg });

    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toContain('weightKg');
  });

  it('rejects an expected delivery date in the past', async () => {
    const res = await api.post('/api/shipments').send({ ...validShipment(), expectedDeliveryDate: '2020-01-01' });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('expectedDeliveryDate');
  });

  it('rejects unknown fields', async () => {
    const res = await api.post('/api/shipments').send({ ...validShipment(), status: 'delivered' });

    expect(res.status).toBe(400);
  });

  it('reports every missing required field', async () => {
    const res = await api.post('/api/shipments').send({});

    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field).sort()).toEqual([
      'consignee',
      'destination',
      'origin',
      'weightKg',
    ]);
  });

  it('saves nothing when the request is invalid', async () => {
    const before = await query('SELECT count(*)::int AS n FROM shipments');
    await api.post('/api/shipments').send({ ...validShipment(), origin: 'Bangalore' });
    const after = await query('SELECT count(*)::int AS n FROM shipments');

    expect(after.rows[0].n).toBe(before.rows[0].n);
  });
});

describe('shipment routes need a signed-in user with the right role', () => {
  it('rejects a list request without a token with 401', async () => {
    const res = await request(app).get('/api/shipments');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('lets a viewer read shipments', async () => {
    const viewer = await createTestUser('viewer');
    const res = await request(app).get(`/api/shipments/${ids[0]}`).set('Authorization', viewer.authHeader);

    expect(res.status).toBe(200);
  });

  it('forbids a viewer from creating a shipment with 403', async () => {
    const viewer = await createTestUser('viewer');
    const res = await request(app).post('/api/shipments').set('Authorization', viewer.authHeader).send(validShipment());

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});
