// POST /api/shipments/:id/events (F-07) against the test database.
const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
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

// A Delhi → Mumbai shipment whose history ends in `status`, last event 1 hour ago.
async function shipmentIn(status) {
  const now = new Date();
  const path = buildStatusPath(status, {
    origin: 'Delhi',
    destination: 'Mumbai',
    via: 'Jaipur',
    delayReason: 'Truck breakdown',
  });
  const events = scheduleEvents(path, new Date(now.getTime() - 3 * 24 * HOUR_MS), new Date(now.getTime() - HOUR_MS));
  const id = await insertShipmentWithEvents(
    pool,
    { origin: 'Delhi', destination: 'Mumbai', consignee: 'Event Test Co', weightKg: 5 },
    events,
    operator.user.id,
  );
  createdIds.push(id);
  return id;
}

async function countEvents(id) {
  const { rows } = await query('SELECT count(*)::int AS n FROM shipment_events WHERE shipment_id = $1', [id]);
  return rows[0].n;
}

const addEvent = (id, body) => api.post(`/api/shipments/${id}/events`).send(body);

describe('POST /api/shipments/:id/events', () => {
  it('adds the event and updates the shipment status and location', async () => {
    const id = await shipmentIn('in_transit');

    const res = await addEvent(id, { status: 'out_for_delivery', location: 'Mumbai' });

    expect(res.status).toBe(201);
    expect(res.body.data.event).toMatchObject({
      status: 'out_for_delivery',
      location: 'Mumbai',
      remarks: null,
      createdBy: { id: operator.user.id, name: operator.user.name },
    });
    expect(res.body.data.shipment).toMatchObject({ id, status: 'out_for_delivery', currentLocation: 'Mumbai' });
    expect(res.body.data.shipment.events).toBeUndefined();

    const detail = await api.get(`/api/shipments/${id}`);
    expect(detail.body.data.events[0].id).toBe(res.body.data.event.id);
  });

  it('accepts a delay with remarks', async () => {
    const id = await shipmentIn('in_transit');

    const res = await addEvent(id, {
      status: 'delayed',
      location: 'Jaipur',
      remarks: '  Awaiting replacement vehicle ',
    });

    expect(res.status).toBe(201);
    expect(res.body.data.event.remarks).toBe('Awaiting replacement vehicle');
  });

  it('returns 409 for a transition the matrix forbids and changes nothing', async () => {
    const id = await shipmentIn('created');
    const before = await countEvents(id);

    const res = await addEvent(id, { status: 'delivered', location: 'Mumbai', recipientName: 'R. Kumar' });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      code: 'INVALID_STATUS_TRANSITION',
      message: 'Cannot change status from Created to Delivered',
    });
    expect(await countEvents(id)).toBe(before);
    const { rows } = await query('SELECT status FROM shipments WHERE id = $1', [id]);
    expect(rows[0].status).toBe('created');
  });

  it('treats delivered as final', async () => {
    const id = await shipmentIn('delivered');

    const res = await addEvent(id, { status: 'in_transit', location: 'Pune' });

    expect(res.status).toBe(409);
  });

  it('rejects a delay without remarks with 400', async () => {
    const id = await shipmentIn('in_transit');

    const res = await addEvent(id, { status: 'delayed', location: 'Jaipur', remarks: '  ' });

    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([
      { field: 'remarks', message: 'Remarks are required for a delay (at least 3 characters)' },
    ]);
  });

  it('rejects "created" as a status, an unknown key and an unknown hub with 400', async () => {
    const id = await shipmentIn('in_transit');

    const created = await addEvent(id, { status: 'created', location: 'Delhi' });
    const extraKey = await addEvent(id, { status: 'in_transit', location: 'Delhi', shipmentId: 9 });
    const badHub = await addEvent(id, { status: 'in_transit', location: 'Bombay' });

    expect(created.status).toBe(400);
    expect(extraKey.status).toBe(400);
    expect(badHub.status).toBe(400);
    expect(badHub.body.error.details[0]).toEqual({
      field: 'location',
      message: 'Location "Bombay" is not a known hub',
    });
  });

  it('rejects an event time before the latest event', async () => {
    const id = await shipmentIn('in_transit');
    const tooEarly = new Date(Date.now() - 30 * 24 * HOUR_MS).toISOString();

    const res = await addEvent(id, { status: 'out_for_delivery', location: 'Mumbai', eventTime: tooEarly });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('eventTime');
  });

  it('rejects an event time more than 5 minutes in the future', async () => {
    const id = await shipmentIn('in_transit');
    const future = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    const res = await addEvent(id, { status: 'out_for_delivery', location: 'Mumbai', eventTime: future });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].message).toBe('Event time cannot be in the future');
  });

  it('accepts an explicit event time between the last event and now', async () => {
    const id = await shipmentIn('in_transit');
    const halfHourAgo = new Date(Date.now() - HOUR_MS / 2).toISOString();

    const res = await addEvent(id, { status: 'out_for_delivery', location: 'Mumbai', eventTime: halfHourAgo });

    expect(res.status).toBe(201);
    expect(res.body.data.event.eventTime).toBe(halfHourAgo);
  });

  it('handles two events sent at the same moment one after the other', async () => {
    const id = await shipmentIn('out_for_delivery');

    // Both are valid from out_for_delivery, but after "delivered" nothing else is allowed.
    const results = await Promise.all([
      addEvent(id, { status: 'delivered', location: 'Mumbai', recipientName: 'R. Kumar' }),
      addEvent(id, { status: 'delivered', location: 'Mumbai', recipientName: 'R. Kumar' }),
    ]);

    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
  });

  it('rejects a non-numeric shipment id with 400', async () => {
    const res = await addEvent('abc', { status: 'in_transit', location: 'Delhi' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 404 for an unknown shipment', async () => {
    const res = await addEvent(999999999, { status: 'in_transit', location: 'Delhi' });

    expect(res.status).toBe(404);
  });

  it('forbids a viewer with 403 and needs a token (401)', async () => {
    const id = await shipmentIn('in_transit');
    const viewer = await createTestUser('viewer');

    const asViewer = await request(app)
      .post(`/api/shipments/${id}/events`)
      .set('Authorization', viewer.authHeader)
      .send({ status: 'out_for_delivery', location: 'Mumbai' });
    const anonymous = await request(app)
      .post(`/api/shipments/${id}/events`)
      .send({ status: 'out_for_delivery', location: 'Mumbai' });

    expect(asViewer.status).toBe(403);
    expect(anonymous.status).toBe(401);
  });
});
