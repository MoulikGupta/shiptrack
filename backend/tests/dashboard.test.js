// GET /api/dashboard/summary (F-08) against the test database.
// This file empties the shipments table first so every number below is known.
const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const { insertShipmentWithEvents } = require('../seeds/shipmentHistory');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');
const config = require('../src/config/env');
const { toDateString } = require('../src/utils/dates');

const app = createApp();
const DAY_MS = 24 * 60 * 60 * 1000;
let viewer;
let operator;

// A shipment whose events are given as [status, location, remarks, daysAgo].
async function shipmentWith(steps, { origin = 'Delhi', destination = 'Mumbai' } = {}) {
  const now = Date.now();
  const events = steps.map(([status, location, remarks, daysAgo]) => ({
    status,
    location,
    remarks,
    eventTime: new Date(now - daysAgo * DAY_MS),
  }));
  return insertShipmentWithEvents(
    pool,
    { origin, destination, consignee: 'Dash Co', weightKg: 1 },
    events,
    operator.user.id,
  );
}

beforeAll(async () => {
  await seedHubs(pool);
  await query('DELETE FROM shipments');
  operator = await createTestUser('operator');
  viewer = await createTestUser('viewer');

  await shipmentWith([['created', 'Delhi', null, 0.1]]);
  await shipmentWith([
    ['created', 'Delhi', null, 3],
    ['in_transit', 'Jaipur', null, 2],
  ]);
  await shipmentWith(
    [
      ['created', 'Pune', null, 3],
      ['in_transit', 'Jaipur', null, 2.5],
      ['delayed', 'Jaipur', 'Road closed', 2],
    ],
    { origin: 'Pune' },
  );
  // Delivered 1 day ago and 20 days ago (outside the 14-day chart).
  await shipmentWith([
    ['created', 'Delhi', null, 5],
    ['in_transit', 'Delhi', null, 4],
    ['delivered', 'Mumbai', null, 1],
  ]);
  await shipmentWith([
    ['created', 'Delhi', null, 25],
    ['in_transit', 'Delhi', null, 24],
    ['delivered', 'Mumbai', null, 20],
  ]);
});

afterAll(async () => {
  await query('DELETE FROM shipments');
  await deleteTestUsers();
  await closePool();
});

const getSummary = () => request(app).get('/api/dashboard/summary').set('Authorization', viewer.authHeader);

describe('GET /api/dashboard/summary', () => {
  it('counts shipments by status', async () => {
    const res = await getSummary();

    expect(res.status).toBe(200);
    expect(res.body.data.totals).toEqual({
      total: 5,
      created: 1,
      inTransit: 1,
      outForDelivery: 0,
      delivered: 2,
      delayed: 1,
    });
  });

  it('gives 14 zero-filled days of deliveries, oldest first, ending today', async () => {
    const { deliveriesPerDay } = (await getSummary()).body.data;

    expect(deliveriesPerDay).toHaveLength(14);
    expect(deliveriesPerDay.map((d) => d.date)).toEqual([...deliveriesPerDay.map((d) => d.date)].sort());
    // Only the delivery 1 day ago is inside the window (the other was 20 days ago).
    expect(deliveriesPerDay.reduce((sum, d) => sum + d.count, 0)).toBe(1);
    expect(deliveriesPerDay.filter((d) => d.count === 0)).toHaveLength(13);
  });

  it('lists delayed shipments with the latest remarks', async () => {
    const { needsAttention } = (await getSummary()).body.data;

    expect(needsAttention).toEqual([
      {
        id: expect.any(Number),
        shipmentNo: expect.stringMatching(/^SHP-/),
        origin: 'Pune',
        destination: 'Mumbai',
        remarks: 'Road closed',
      },
    ]);
  });

  it('lists the 10 latest events, newest first, with who added them', async () => {
    const { recentActivity } = (await getSummary()).body.data;

    expect(recentActivity).toHaveLength(10);
    expect(recentActivity[0]).toMatchObject({ status: 'created', location: 'Delhi', userName: operator.user.name });
    const times = recentActivity.map((e) => Date.parse(e.eventTime));
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it('ranks hubs by shipments still on the move', async () => {
    const { hubLoad } = (await getSummary()).body.data;

    // Not delivered: created @Delhi, in_transit @Jaipur, delayed @Jaipur.
    expect(hubLoad).toEqual([
      { hub: 'Jaipur', activeShipments: 2 },
      { hub: 'Delhi', activeShipments: 1 },
    ]);
  });

  it('gives the map only shipments still on the move, newest update first', async () => {
    const res = await request(app).get('/api/dashboard/map').set('Authorization', viewer.authHeader);

    expect(res.status).toBe(200);
    expect(res.body.data.map((s) => s.status).sort()).toEqual(['created', 'delayed', 'in_transit']);
    expect(res.body.data[0].status).toBe('created'); // its only event is 2 hours old; the others are days old
    expect(res.body.data).toContainEqual({
      id: expect.any(Number),
      shipmentNo: expect.stringMatching(/^SHP-/),
      origin: 'Pune',
      destination: 'Mumbai',
      status: 'delayed',
      currentLocation: 'Jaipur',
      expectedDeliveryDate: null, // for the map's hover card
      atRisk: false, // no planned route (A-16)
    });
  });

  it('gives hub activity: events recorded today and shipments on the move there now', async () => {
    const res = await request(app).get('/api/dashboard/hub-activity').set('Authorization', viewer.authHeader);

    expect(res.status).toBe(200);
    // Only the Delhi "created" event (2.4 h ago) can fall on today; near midnight it is yesterday's.
    const today = toDateString(new Date(), config.appTimezone);
    const delhiEventIsToday = toDateString(new Date(Date.now() - 0.1 * DAY_MS), config.appTimezone) === today;
    expect(res.body.data).toEqual(
      expect.arrayContaining([
        { hub: 'Jaipur', eventsToday: 0, shipmentsHere: 2 },
        { hub: 'Delhi', eventsToday: delhiEventIsToday ? 1 : 0, shipmentsHere: 1 },
      ]),
    );
    // Mumbai only has old deliveries: nothing today and nothing on the move there, so it is left out.
    expect(res.body.data.map((row) => row.hub)).not.toContain('Mumbai');
    expect(res.body.data).toHaveLength(2);
  });

  it('hub activity needs a token (401)', async () => {
    const res = await request(app).get('/api/dashboard/hub-activity');

    expect(res.status).toBe(401);
  });

  it('needs a token (401)', async () => {
    const res = await request(app).get('/api/dashboard/summary');

    expect(res.status).toBe(401);
  });
});
