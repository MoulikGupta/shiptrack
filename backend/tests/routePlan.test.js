// Planned routes (ADVANCED_TRACK A-16): PUT/DELETE /api/shipments/:id/route and the route in the detail.
const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const HOUR = 60 * 60 * 1000;
const createdIds = [];
let operator;
let viewer;

beforeAll(async () => {
  await seedHubs(pool);
  operator = await createTestUser('operator');
  viewer = await createTestUser('viewer');
});

afterAll(async () => {
  await query('DELETE FROM shipments WHERE id = ANY($1::bigint[])', [createdIds]);
  await deleteTestUsers();
  await closePool();
});

const as = (user, req) => req.set('Authorization', user.authHeader);
const inHours = (hours) => new Date(Date.now() + hours * HOUR).toISOString();
const savePlan = (id, stops, user = operator) =>
  as(user, request(app).put(`/api/shipments/${id}/route`)).send({ stops });
const clearPlan = (id, user = operator) => as(user, request(app).delete(`/api/shipments/${id}/route`));
const getShipment = (id) => as(viewer, request(app).get(`/api/shipments/${id}`));
const PLAN = [
  { hub: 'Delhi', plannedArrival: inHours(0) }, // the shipment is created (at Delhi) right after
  { hub: 'Jaipur', plannedArrival: inHours(24) },
  { hub: 'Mumbai', plannedArrival: inHours(48) },
];

async function createShipment(overrides = {}) {
  const res = await as(operator, request(app).post('/api/shipments')).send({
    origin: 'Delhi',
    destination: 'Mumbai',
    consignee: 'Route Plan Co',
    weightKg: 3,
    ...overrides,
  });
  createdIds.push(res.body.data.id);
  return res.body.data;
}

async function auditActions(shipmentId) {
  const { rows } = await query(
    "SELECT action, before_data, after_data FROM audit_logs WHERE entity_type = 'shipment' AND entity_id = $1 AND action LIKE 'shipment.route%' ORDER BY id",
    [shipmentId],
  );
  return rows;
}

describe('PUT /api/shipments/:id/route', () => {
  it('saves a plan and returns the shipment with its progress', async () => {
    const shipment = await createShipment();

    const res = await savePlan(shipment.id, PLAN);

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(shipment.id);
    expect(res.body.data.route).toMatchObject({ currentStop: 0, atRisk: false, lateMinutes: 0 });
    expect(res.body.data.route.stops.map((stop) => [stop.seq, stop.hub, stop.reached])).toEqual([
      [1, 'Delhi', true],
      [2, 'Jaipur', false],
      [3, 'Mumbai', false],
    ]);
    // On time: the prediction is the planned arrival (give or take the seconds the test takes).
    expect(Math.abs(new Date(res.body.data.route.predictedArrival) - new Date(PLAN[2].plannedArrival))).toBeLessThan(
      60 * 1000,
    );
  });

  it('shows no route on a shipment without a plan', async () => {
    const shipment = await createShipment();

    expect((await getShipment(shipment.id)).body.data.route).toBeNull();
  });

  it('moves the progress on when an event is recorded at the next planned hub', async () => {
    const shipment = await createShipment();
    await savePlan(shipment.id, PLAN);

    await as(operator, request(app).post(`/api/shipments/${shipment.id}/events`)).send({
      status: 'in_transit',
      location: 'Jaipur',
    });
    const route = (await getShipment(shipment.id)).body.data.route;

    expect(route.currentStop).toBe(1);
    expect(route.stops[1].actualArrival).not.toBeNull();
    // Reached about 24 h early, so the predicted arrival moves forward by the same amount.
    expect(route.lateMinutes).toBeLessThan(-23 * 60);
  });

  it('replaces the whole plan and records before and after in the audit log', async () => {
    const shipment = await createShipment();
    await savePlan(shipment.id, PLAN);
    const shorter = [PLAN[0], PLAN[2]];

    const res = await savePlan(shipment.id, shorter);
    const entries = await auditActions(shipment.id);

    expect(res.body.data.route.stops.map((stop) => stop.hub)).toEqual(['Delhi', 'Mumbai']);
    expect(entries.map((entry) => entry.action)).toEqual(['shipment.route_plan', 'shipment.route_plan']);
    expect(entries[0].before_data).toBeNull();
    expect(entries[1].before_data.stops.map((stop) => stop.hub)).toEqual(['Delhi', 'Jaipur', 'Mumbai']);
    expect(entries[1].after_data.stops).toEqual(
      shorter.map(({ hub, plannedArrival }) => ({ hub, plannedArrival: new Date(plannedArrival).toISOString() })),
    );
  });

  it.each([
    ['does not start at the origin', [{ ...PLAN[0], hub: 'Jaipur' }, PLAN[2]], 'stops.0.hub'],
    ['does not end at the destination', [PLAN[0], { ...PLAN[2], hub: 'Pune' }], 'stops.1.hub'],
    ['names an unknown hub', [PLAN[0], { ...PLAN[1], hub: 'Atlantis' }, PLAN[2]], 'stops.1.hub'],
    ['visits a hub twice', [PLAN[0], { ...PLAN[1], hub: 'Delhi' }, PLAN[2]], 'stops.1.hub'],
    [
      'plans a stop before the one before it',
      [PLAN[0], PLAN[2], { ...PLAN[1], hub: 'Mumbai' }],
      'stops.2.plannedArrival',
    ],
    ['has only one stop', [PLAN[0]], 'stops'],
    [
      'has a time without a timezone',
      [PLAN[0], { ...PLAN[2], plannedArrival: '2026-12-25T10:00' }],
      'stops.1.plannedArrival',
    ],
  ])('rejects a plan that %s (400)', async (_, stops, field) => {
    const shipment = await createShipment();

    const res = await savePlan(shipment.id, stops);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((detail) => detail.field)).toContain(field);
    expect((await getShipment(shipment.id)).body.data.route).toBeNull();
  });

  it('rejects unknown fields (400)', async () => {
    const shipment = await createShipment();

    const res = await as(operator, request(app).put(`/api/shipments/${shipment.id}/route`)).send({
      stops: PLAN,
      shipmentNo: 'SHP-1',
    });

    expect(res.status).toBe(400);
  });

  it('refuses viewers (403)', async () => {
    const shipment = await createShipment();

    const res = await savePlan(shipment.id, PLAN, viewer);

    expect(res.status).toBe(403);
  });

  it('answers 404 for a shipment that does not exist', async () => {
    expect((await savePlan(999999999, PLAN)).status).toBe(404);
  });

  it('refuses to change the route of a delivered shipment (409)', async () => {
    const shipment = await createShipment();
    await savePlan(shipment.id, PLAN);
    const addEvent = (body) => as(operator, request(app).post(`/api/shipments/${shipment.id}/events`)).send(body);
    await addEvent({ status: 'in_transit', location: 'Jaipur' });
    await addEvent({ status: 'out_for_delivery', location: 'Mumbai' });
    await addEvent({ status: 'delivered', location: 'Mumbai', recipientName: 'Asha Rao' });

    const save = await savePlan(shipment.id, PLAN);
    const clear = await clearPlan(shipment.id);
    const route = (await getShipment(shipment.id)).body.data.route;

    expect(save.status).toBe(409);
    expect(clear.status).toBe(409);
    expect(route.stops.every((stop) => stop.reached)).toBe(true);
    expect(route.atRisk).toBe(false);
  });
});

describe('DELETE /api/shipments/:id/route', () => {
  it('removes the plan once and is harmless when repeated', async () => {
    const shipment = await createShipment();
    await savePlan(shipment.id, PLAN);

    const first = await clearPlan(shipment.id);
    const second = await clearPlan(shipment.id);

    expect(first.status).toBe(204);
    expect(second.status).toBe(204);
    expect((await getShipment(shipment.id)).body.data.route).toBeNull();
    expect((await auditActions(shipment.id)).map((entry) => entry.action)).toEqual([
      'shipment.route_plan',
      'shipment.route_clear',
    ]);
  });

  it('refuses viewers (403) and unknown shipments (404)', async () => {
    const shipment = await createShipment();

    expect((await clearPlan(shipment.id, viewer)).status).toBe(403);
    expect((await clearPlan(999999999)).status).toBe(404);
  });
});

describe('editing the shipment', () => {
  it('removes the plan when the destination changes, because the plan no longer ends there', async () => {
    const shipment = await createShipment();
    await savePlan(shipment.id, PLAN);

    const res = await as(operator, request(app).put(`/api/shipments/${shipment.id}`)).send({
      destination: 'Pune',
      version: shipment.version,
    });

    expect(res.status).toBe(200);
    expect(res.body.data.route).toBeNull();
    expect((await auditActions(shipment.id)).map((entry) => entry.action)).toContain('shipment.route_clear');
  });

  it('keeps the plan when other fields change', async () => {
    const shipment = await createShipment();
    await savePlan(shipment.id, PLAN);

    const res = await as(operator, request(app).put(`/api/shipments/${shipment.id}`)).send({
      consignee: 'Renamed Co',
      version: shipment.version,
    });

    expect(res.body.data.route.stops).toHaveLength(3);
  });
});
