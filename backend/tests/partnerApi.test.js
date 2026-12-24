// Partner API (ADVANCED_TRACK A-15): X-API-Key, scopes, the same F-07 rules, audit trail, rate limit.
const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const { PARTNER_MAX_REQUESTS } = require('../src/middleware/rateLimit');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const createdShipmentIds = [];
let admin;
let operator;

beforeAll(async () => {
  await seedHubs(pool);
  admin = await createTestUser('admin');
  operator = await createTestUser('operator');
});

afterAll(async () => {
  await query('DELETE FROM shipments WHERE id = ANY($1::bigint[])', [createdShipmentIds]);
  await deleteTestUsers();
  await closePool();
});

async function newKey(scopes, { name = 'Carrier test', creator = admin } = {}) {
  const res = await request(app).post('/api/api-keys').set('Authorization', creator.authHeader).send({ name, scopes });
  return res.body.data;
}

async function newShipment() {
  const res = await request(app)
    .post('/api/shipments')
    .set('Authorization', operator.authHeader)
    .send({ origin: 'Delhi', destination: 'Mumbai', consignee: 'Partner Test Co', weightKg: 5 });
  createdShipmentIds.push(res.body.data.id);
  return res.body.data;
}

const partner = (key, method, path) => request(app)[method](`/api/partner${path}`).set('X-API-Key', key);

describe('X-API-Key authentication', () => {
  it('refuses a request without a key (401)', async () => {
    const res = await request(app).get('/api/partner/shipments');

    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Send an API key in the X-API-Key header');
  });

  it('gives the same 401 for a malformed key, a wrong secret, a revoked key and a deactivated creator', async () => {
    const key = await newKey(['shipments:read']);
    const wrongSecret = `${key.key.slice(0, -4)}AAAA`;
    const revoked = await newKey(['shipments:read']);
    await request(app).delete(`/api/api-keys/${revoked.id}`).set('Authorization', admin.authHeader);
    const leaver = await createTestUser('admin');
    const orphan = await newKey(['shipments:read'], { creator: leaver });
    await query('UPDATE users SET is_active = false WHERE id = $1', [leaver.user.id]);

    for (const presented of ['not-a-key', wrongSecret, revoked.key, orphan.key]) {
      const res = await partner(presented, 'get', '/shipments');
      expect(res.status).toBe(401);
      expect(res.body.error.message).toBe('Invalid or revoked API key');
    }
  });

  it('is not accepted by the normal API, which needs a person', async () => {
    const key = await newKey(['shipments:read']);

    const res = await request(app).get('/api/shipments').set('X-API-Key', key.key);

    expect(res.status).toBe(401);
  });

  it('records when the key was last used', async () => {
    const key = await newKey(['shipments:read']);

    await partner(key.key, 'get', '/shipments');
    const { rows } = await query('SELECT last_used_at FROM api_keys WHERE id = $1', [key.id]);

    expect(rows[0].last_used_at).not.toBeNull();
  });
});

describe('shipments:read', () => {
  it('lists and reads shipments', async () => {
    const key = await newKey(['shipments:read']);
    const shipment = await newShipment();

    const list = await partner(key.key, 'get', `/shipments?q=${shipment.shipmentNo}`);
    const one = await partner(key.key, 'get', `/shipments/${shipment.id}`);

    expect(list.status).toBe(200);
    expect(list.body.data.map((row) => row.id)).toEqual([shipment.id]);
    expect(one.status).toBe(200);
    expect(one.body.data.events).toHaveLength(1);
  });

  it('is required for reading (403 for a write-only key)', async () => {
    const key = await newKey(['events:write']);

    const res = await partner(key.key, 'get', '/shipments');

    expect(res.status).toBe(403);
    expect(res.body.error.message).toBe('This API key does not have the shipments:read scope');
  });
});

describe('events:write', () => {
  it('adds an event under the same rules, recorded as the key on the event and in the audit log', async () => {
    const key = await newKey(['events:write'], { name: 'BlueDart' });
    const shipment = await newShipment();

    const res = await partner(key.key, 'post', `/shipments/${shipment.id}/events`).send({
      status: 'in_transit',
      location: 'Jaipur',
    });

    expect(res.status).toBe(201);
    const detail = await request(app).get(`/api/shipments/${shipment.id}`).set('Authorization', operator.authHeader);
    expect(detail.body.data.events[0]).toMatchObject({
      status: 'in_transit',
      createdBy: { id: admin.user.id },
      apiKey: { id: key.id, name: 'BlueDart' },
    });
    const { rows } = await query(
      "SELECT actor_id, api_key_id FROM audit_logs WHERE action = 'event.add' AND entity_id = $1",
      [shipment.id],
    );
    expect(rows).toEqual([{ actor_id: String(admin.user.id), api_key_id: String(key.id) }]);
  });

  it('applies the F-07 rules: transitions (409) and delay remarks (400)', async () => {
    const key = await newKey(['events:write']);
    const shipment = await newShipment();

    const skip = await partner(key.key, 'post', `/shipments/${shipment.id}/events`).send({
      status: 'delivered',
      location: 'Mumbai',
      recipientName: 'Asha Rao',
    });
    await partner(key.key, 'post', `/shipments/${shipment.id}/events`).send({
      status: 'in_transit',
      location: 'Jaipur',
    });
    const delayed = await partner(key.key, 'post', `/shipments/${shipment.id}/events`).send({
      status: 'delayed',
      location: 'Jaipur',
    });

    expect(skip.status).toBe(409);
    expect(skip.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect(delayed.status).toBe(400);
  });

  it('honours an Idempotency-Key, so a retried post adds one event', async () => {
    const key = await newKey(['events:write']);
    const shipment = await newShipment();
    const post = () =>
      partner(key.key, 'post', `/shipments/${shipment.id}/events`)
        .set('Idempotency-Key', '5b0e7f3c-9a2d-4c61-8e4f-1d2c3b4a5e6f')
        .send({ status: 'in_transit', location: 'Jaipur' });

    const first = await post();
    const retry = await post();
    const { rows } = await query('SELECT count(*)::int AS n FROM shipment_events WHERE shipment_id = $1', [
      shipment.id,
    ]);

    expect(first.status).toBe(201);
    expect(retry.headers['idempotency-replayed']).toBe('true');
    expect(rows[0].n).toBe(2);
  });

  it('is required for writing (403 for a read-only key)', async () => {
    const key = await newKey(['shipments:read']);
    const shipment = await newShipment();

    const res = await partner(key.key, 'post', `/shipments/${shipment.id}/events`).send({
      status: 'in_transit',
      location: 'Jaipur',
    });

    expect(res.status).toBe(403);
  });
});

describe('rate limit', () => {
  it(`allows ${PARTNER_MAX_REQUESTS} requests a minute per key, then 429, without affecting other keys`, async () => {
    const busy = await newKey(['shipments:read']);
    const quiet = await newKey(['shipments:read']);
    const limitedApp = createApp(); // a fresh counter
    const call = (key) => request(limitedApp).get('/api/partner/shipments?pageSize=1').set('X-API-Key', key);

    for (let i = 0; i < PARTNER_MAX_REQUESTS; i += 1) {
      expect((await call(busy.key)).status).toBe(200);
    }
    const blocked = await call(busy.key);

    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect((await call(quiet.key)).status).toBe(200);
  });
});
