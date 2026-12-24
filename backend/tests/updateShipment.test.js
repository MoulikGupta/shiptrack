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
  const path = buildStatusPath(status, {
    origin: 'Delhi',
    destination: 'Mumbai',
    via: 'Jaipur',
    delayReason: 'Truck breakdown',
  });
  const events = scheduleEvents(path, new Date(now.getTime() - 48 * HOUR_MS), now);
  const id = await insertShipmentWithEvents(
    pool,
    { origin: 'Delhi', destination: 'Mumbai', consignee: 'Edit Test Co', weightKg: 5 },
    events,
    operator.user.id,
  );
  createdIds.push(id);
  return id;
}

// undefined when there is no such shipment
const versionOf = async (id) => (await query('SELECT version FROM shipments WHERE id = $1', [id])).rows[0]?.version;
const put = (id, body) => api.put(`/api/shipments/${id}`).send(body);

// Sends the edit with the shipment's current version, as the edit form does (A-03).
async function update(id, body) {
  // A non-numeric id cannot be looked up; the request is refused (400) before the version matters.
  const version = /^\d+$/.test(String(id)) ? ((await versionOf(id)) ?? 1) : 1;
  return put(id, { version, ...body });
}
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
    ['no field to change (only the version)', {}],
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

  it('rejects a non-numeric id with 400', async () => {
    const res = await update('abc', { consignee: 'Nobody' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 404 for an unknown shipment', async () => {
    const res = await update(999999999, { consignee: 'Nobody' });

    expect(res.status).toBe(404);
  });

  it('forbids a viewer with 403 and needs a token (401)', async () => {
    const id = await shipmentIn('created');
    const viewer = await createTestUser('viewer');

    const asViewer = await request(app)
      .put(`/api/shipments/${id}`)
      .set('Authorization', viewer.authHeader)
      .send({ consignee: 'Viewer Co', version: 1 });
    const anonymous = await request(app).put(`/api/shipments/${id}`).send({ consignee: 'Anon Co', version: 1 });

    expect(asViewer.status).toBe(403);
    expect(anonymous.status).toBe(401);
  });
});

describe('optimistic concurrency (A-03)', () => {
  it('starts a shipment at version 1 and returns it in the shipment object', async () => {
    const id = await shipmentIn('created');

    const res = await api.get(`/api/shipments/${id}`);

    expect(res.body.data.version).toBe(1);
  });

  it('adds 1 to the version on every edit and returns the new version', async () => {
    const id = await shipmentIn('created');

    const first = await put(id, { version: 1, consignee: 'First Edit Ltd' });
    const second = await put(id, { version: 2, consignee: 'Second Edit Ltd' });

    expect(first.status).toBe(200);
    expect(first.body.data.version).toBe(2);
    expect(second.status).toBe(200);
    expect(second.body.data.version).toBe(3);
  });

  it('adds 1 to the version when an event is added', async () => {
    const id = await shipmentIn('created');

    const res = await api.post(`/api/shipments/${id}/events`).send({ status: 'in_transit', location: 'Jaipur' });

    expect(res.status).toBe(201);
    expect(res.body.data.shipment.version).toBe(2);
    expect(await versionOf(id)).toBe(2);
  });

  it('returns 409 STALE_VERSION with the latest shipment for an old version, and changes nothing', async () => {
    const id = await shipmentIn('created');
    await put(id, { version: 1, consignee: 'Saved First Ltd' });

    const res = await put(id, { version: 1, consignee: 'Would Overwrite Ltd' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('STALE_VERSION');
    expect(res.body.error.message).toMatch(/changed by someone else/);
    expect(res.body.error.current).toMatchObject({ id, consignee: 'Saved First Ltd', version: 2 });
    expect(res.body.error.current.events).toBeUndefined();
    const { rows } = await query('SELECT consignee, version FROM shipments WHERE id = $1', [id]);
    expect(rows[0]).toEqual({ consignee: 'Saved First Ltd', version: 2 });
  });

  it('refuses an edit opened before an event was added', async () => {
    const id = await shipmentIn('created');
    await api.post(`/api/shipments/${id}/events`).send({ status: 'in_transit', location: 'Jaipur' });

    const res = await put(id, { version: 1, expectedDeliveryDate: inDays(4) });

    expect(res.status).toBe(409);
    expect(res.body.error.current.status).toBe('in_transit');
  });

  it('lets exactly one of two simultaneous edits of the same version win', async () => {
    const id = await shipmentIn('created');

    const results = await Promise.all([
      put(id, { version: 1, consignee: 'Alpha Traders' }),
      put(id, { version: 1, consignee: 'Beta Traders' }),
    ]);

    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    const winner = results.find((res) => res.status === 200).body.data.consignee;
    const { rows } = await query('SELECT consignee, version FROM shipments WHERE id = $1', [id]);
    expect(rows[0]).toEqual({ consignee: winner, version: 2 });
  });

  it.each([
    ['missing', undefined],
    ['zero', 0],
    ['text', '1'],
    ['a fraction', 1.5],
  ])('rejects a %s version with 400', async (_label, version) => {
    const id = await shipmentIn('created');

    const res = await put(id, { version, consignee: 'No Version Ltd' });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('version');
  });

  it('checks the shipment exists before the version (404, not 409)', async () => {
    const res = await put(999999999, { version: 1, consignee: 'Nobody' });

    expect(res.status).toBe(404);
  });
});
