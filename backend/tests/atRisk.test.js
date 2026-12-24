// "At risk" outside the shipment detail (A-16 follow-up): list badge and ?atRisk filter, CSV export
// filter, dashboard summary and map. All use routePlan/atRisk.js, the same rule as the detail.
const request = require('supertest');
const createApp = require('../src/app');
const config = require('../src/config/env');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const { toDateString } = require('../src/utils/dates');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const HOUR = 60 * 60 * 1000;
const createdIds = [];
let admin;
let operator;
let viewer;
let late; // planned, ETA today, a stop missed long ago -> at risk
let onTime; // planned, ETA today, everything still ahead -> not at risk
let unplanned; // no plan -> never at risk

const as = (user, req) => req.set('Authorization', user.authHeader);
const inHours = (hours) => new Date(Date.now() + hours * HOUR).toISOString();

// ETA as a calendar day in APP_TIMEZONE, `days` from today.
const etaIn = (days) => toDateString(new Date(Date.now() + days * 24 * HOUR), config.appTimezone);

async function createPlannedShipment(stops, eta = etaIn(0)) {
  const res = await as(operator, request(app).post('/api/shipments')).send({
    origin: 'Delhi',
    destination: 'Mumbai',
    consignee: 'At Risk Test Co',
    weightKg: 2,
    expectedDeliveryDate: eta,
  });
  createdIds.push(res.body.data.id);
  if (stops) {
    const plan = await as(operator, request(app).put(`/api/shipments/${res.body.data.id}/route`)).send({ stops });
    expect(plan.status).toBe(200);
  }
  return res.body.data;
}

beforeAll(async () => {
  await seedHubs(pool);
  admin = await createTestUser('admin');
  operator = await createTestUser('operator');
  viewer = await createTestUser('viewer');
  // Delhi was due 1002 hours before the shipment got there, so it runs ~42 days late: the predicted
  // arrival is weeks after today's ETA, and it is the latest-running shipment in the database.
  late = await createPlannedShipment([
    { hub: 'Delhi', plannedArrival: inHours(-1002) },
    { hub: 'Jaipur', plannedArrival: inHours(-1000) },
    { hub: 'Mumbai', plannedArrival: inHours(30) },
  ]);
  // On plan, and the ETA is 3 days away: never at risk, whatever the time of day the test runs.
  onTime = await createPlannedShipment(
    [
      { hub: 'Delhi', plannedArrival: inHours(0) },
      { hub: 'Mumbai', plannedArrival: inHours(1) },
    ],
    etaIn(3),
  );
  unplanned = await createPlannedShipment(null);
});

afterAll(async () => {
  await query('DELETE FROM shipments WHERE id = ANY($1::bigint[])', [createdIds]);
  await deleteTestUsers();
  await closePool();
});

const list = (params) => as(viewer, request(app).get('/api/shipments')).query({ pageSize: 100, ...params });

describe('GET /api/shipments atRisk', () => {
  it('flags each row: true only for the shipment predicted after its ETA', async () => {
    const res = await list({ q: 'At Risk Test Co' });

    expect(res.status).toBe(200);
    const flags = Object.fromEntries(res.body.data.map((row) => [row.id, row.atRisk]));
    expect(flags).toEqual({ [late.id]: true, [onTime.id]: false, [unplanned.id]: false });
  });

  it('agrees with route.atRisk in the shipment detail', async () => {
    const res = await as(viewer, request(app).get(`/api/shipments/${late.id}`));

    expect(res.body.data.route.atRisk).toBe(true);
  });

  it('?atRisk=true lists only at-risk shipments and counts them in meta.total', async () => {
    const res = await list({ q: 'At Risk Test Co', atRisk: 'true' });

    expect(res.status).toBe(200);
    expect(res.body.data.map((row) => row.id)).toEqual([late.id]);
    expect(res.body.meta.total).toBe(1);
  });

  it('?atRisk=false is the same as no filter', async () => {
    const res = await list({ q: 'At Risk Test Co', atRisk: 'false' });

    expect(res.body.meta.total).toBe(3);
  });

  it('returns no rows, not an error, when nothing matches together with another filter', async () => {
    const res = await list({ q: 'At Risk Test Co', atRisk: 'true', status: 'delayed' });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it('rejects an atRisk value other than true or false (400)', async () => {
    const res = await list({ atRisk: 'yes' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('stops counting a shipment once it is delivered', async () => {
    const shipment = await createPlannedShipment([
      { hub: 'Delhi', plannedArrival: inHours(-50) },
      { hub: 'Mumbai', plannedArrival: inHours(30) }, // predicted ~80 h from now: after today's ETA
    ]);
    expect((await list({ q: shipment.shipmentNo, atRisk: 'true' })).body.meta.total).toBe(1);

    for (const [status, location] of [
      ['in_transit', 'Delhi'],
      ['out_for_delivery', 'Mumbai'],
      ['delivered', 'Mumbai'],
    ]) {
      const event = await as(operator, request(app).post(`/api/shipments/${shipment.id}/events`)).send({
        status,
        location,
        ...(status === 'delivered' ? { recipientName: 'R. Kumar' } : {}),
      });
      expect(event.status).toBe(201);
    }

    expect((await list({ q: shipment.shipmentNo, atRisk: 'true' })).body.meta.total).toBe(0);
  });
});

describe('GET /api/shipments/export.csv?atRisk=true', () => {
  it('exports only the at-risk shipments', async () => {
    const res = await as(admin, request(app).get('/api/shipments/export.csv')).query({
      q: 'At Risk Test Co',
      atRisk: 'true',
    });

    expect(res.status).toBe(200);
    const lines = res.text.trim().split(/\r?\n/);
    expect(lines).toHaveLength(2); // header + the late shipment
    expect(lines[1]).toContain(late.shipmentNo);
  });
});

describe('dashboard', () => {
  it('summary has atRisk with a total and the latest-running shipments first', async () => {
    const res = await as(viewer, request(app).get('/api/dashboard/summary'));

    expect(res.status).toBe(200);
    const { atRisk } = res.body.data;
    expect(atRisk.total).toBeGreaterThanOrEqual(1);
    expect(atRisk.items.length).toBeLessThanOrEqual(5);
    expect(atRisk.items[0]).toEqual({
      id: late.id,
      shipmentNo: late.shipmentNo,
      origin: 'Delhi',
      destination: 'Mumbai',
      expectedDeliveryDate: etaIn(0),
      predictedArrival: expect.any(String),
      lateMinutes: expect.any(Number),
    });
    expect(atRisk.items.map((item) => item.id)).not.toContain(onTime.id);
  });

  it('keeps needsAttention for delayed shipments only (the bell reads it)', async () => {
    const res = await as(viewer, request(app).get('/api/dashboard/summary'));

    expect(res.body.data.needsAttention.map((item) => item.id)).not.toContain(late.id);
  });

  it('map flags at-risk shipments', async () => {
    const res = await as(viewer, request(app).get('/api/dashboard/map'));

    expect(res.status).toBe(200);
    const byId = Object.fromEntries(res.body.data.map((shipment) => [shipment.id, shipment.atRisk]));
    expect(byId[late.id]).toBe(true);
    expect(byId[onTime.id]).toBe(false);
  });
});
