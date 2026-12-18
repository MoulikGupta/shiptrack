// PUT /api/shipments/:id (F-06) against the test database.
const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
const { addDays, todayString } = require('../src/utils/dates');
const config = require('../src/config/env');
const { seedHubs } = require('../seeds/hubs');
const { buildStatusPath, scheduleEvents, insertShipmentWithEvents } = require('../seeds/shipmentHistory');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const api = request.agent(app); // signed in as an operator
const HOUR_MS = 60 * 60 * 1000;
const createdIds = [];
let operator;

beforeAll(async () => {
  await seedHubs(pool);
  operator = await createTestUser('operator');
  api.set('Authorization', operator.authHeader);
});

afterAll(async () => {
  await query('DELETE FROM shipments WHERE id = ANY($1::bigint[])', [createdIds]);
  await deleteTestUsers();
  await closePool();
});

// A Delhi → Mumbai shipment in `status`, created 2 days ago.
async function shipmentIn(status) {
  const now = new Date();
  const path = buildStatusPath(status, { origin: 'Delhi', destination: 'Mumbai', via: 'Jaipur', delayReason: 'Truck breakdown' });
  const events = scheduleEvents(path, new Date(now.getTime() - 48 * HOUR_MS), now);
  const id = await insertShipmentWithEvents(pool, { origin: 'Delhi', destination: 'Mumbai', consignee: 'Edit Test Co', weightKg: 5 }, events, operator.user.id);
  createdIds.push(id);
  return id;
}

const update = (id, body) => api.put(`/api/shipments/${id}`).send(body);
const inDays = (days) => addDays(todayString(config.appTimezone), days);

describe('PUT /api/shipments/:id', () => {
  it('changes only the fields sent and updates updatedAt', async () => {
    const id = await shipmentIn('in_transit');
    const before = (await api.get(`/api/shipments/${id}`)).body.data;

    const res = await update(id, { consignee: '  New Name Ltd ', weightKg: 7.25, expectedDeliveryDate: inDays(3) });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      consignee: 'New Name Ltd',
      weightKg: 7.25,
      expectedDeliveryDate: inDays(3),
      origin: 'Delhi',
      destination: 'Mumbai',
      status: 'in_transit',
    });
    expect(res.body.data.events).toBeUndefined();
    expect(Date.parse(res.body.data.updatedAt)).toBeGreaterThan(Date.parse(before.updatedAt));
  });

  it('clears the expected delivery date with null', async () => {
    const id = await shipmentIn('created');
    await update(id, { expectedDeliveryDate: inDays(2) });

    const res = await update(id, { expectedDeliveryDate: null });

    expect(res.body.data.expectedDeliveryDate).toBeNull();
  });

  it('lets origin and destination change while the shipment is still created', async () => {
    const id = await shipmentIn('created');

    const res = await update(id, { origin: 'Pune', destination: 'Kochi' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ origin: 'Pune', destination: 'Kochi' });
  });

  it('returns 409 LOCKED_FIELD for an origin change after the shipment has left, and changes nothing', async () => {
    const id = await shipmentIn('in_transit');

    const res = await update(id, { origin: 'Pune', consignee: 'Should Not Save' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('LOCKED_FIELD');
    expect(res.body.error.details[0].field).toBe('origin');
    const { rows } = await query('SELECT origin, consignee FROM shipments WHERE id = $1', [id]);
    expect(rows[0]).toEqual({ origin: 'Delhi', consignee: 'Edit Test Co' });
  });

  it('accepts the unchanged origin on a locked shipment (forms send all fields)', async () => {
    const id = await shipmentIn('delivered');

    const res = await update(id, { origin: 'Delhi', destination: 'Mumbai', consignee: 'Same Route Ltd' });

    expect(res.status).toBe(200);
  });

  it('rejects a destination equal to the current origin', async () => {
    const id = await shipmentIn('created');

    const res = await update(id, { destination: 'Delhi' });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0]).toEqual({ field: 'destination', message: 'Destination must differ from origin' });
  });

  it.each([
    ['an empty body', {}],
    ['status (not editable)', { status: 'delivered' }],
    ['shipmentNo (not editable)', { shipmentNo: 'SHP-1' }],
    ['a zero weight', { weightKg: 0 }],
    ['a one-letter consignee', { consignee: 'A' }],
    ['a past delivery date', { expectedDeliveryDate: '2020-01-01' }],
    ['an unknown hub', { origin: 'Bangalore' }],
  ])('rejects %s with 400', async (_label, body) => {
    const id = await shipmentIn('created');

    const res = await update(id, body);

    expect(res.status).toBe(400);
  });

  it('returns 404 for an unknown shipment', async () => {
    const res = await update(999999999, { consignee: 'Nobody' });

    expect(res.status).toBe(404);
  });

  it('forbids a viewer with 403 and needs a token (401)', async () => {
    const id = await shipmentIn('created');
    const viewer = await createTestUser('viewer');

    const asViewer = await request(app).put(`/api/shipments/${id}`).set('Authorization', viewer.authHeader).send({ consignee: 'Viewer Co' });
    const anonymous = await request(app).put(`/api/shipments/${id}`).send({ consignee: 'Anon Co' });

    expect(asViewer.status).toBe(403);
    expect(anonymous.status).toBe(401);
  });
});
