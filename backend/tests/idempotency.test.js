// Idempotency keys (ADVANCED_TRACK A-04) on POST /api/shipments and POST /api/shipments/:id/events.
const { randomUUID } = require('node:crypto');
const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const { canonicalJson, deleteExpiredKeys, hashRequest } = require('../src/modules/idempotency/service');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
let operator;
let otherOperator;

beforeAll(async () => {
  await seedHubs(pool);
  operator = await createTestUser('operator');
  otherOperator = await createTestUser('operator');
});

afterAll(async () => {
  const userIds = [operator.user.id, otherOperator.user.id];
  await query('DELETE FROM shipments WHERE created_by = ANY($1::bigint[])', [userIds]);
  await deleteTestUsers(); // removes their idempotency keys too (ON DELETE CASCADE)
  await closePool();
});

const newShipment = (consignee) => ({ origin: 'Delhi', destination: 'Mumbai', consignee, weightKg: 12 });

function create(body, key, as = operator) {
  const req = request(app).post('/api/shipments').set('Authorization', as.authHeader);
  if (key) req.set('Idempotency-Key', key);
  return req.send(body);
}

function addEvent(shipmentId, body, key) {
  return request(app)
    .post(`/api/shipments/${shipmentId}/events`)
    .set('Authorization', operator.authHeader)
    .set('Idempotency-Key', key)
    .send(body);
}

async function countShipments(consignee) {
  const { rows } = await query('SELECT count(*)::int AS n FROM shipments WHERE consignee = $1', [consignee]);
  return rows[0].n;
}

describe('Idempotency-Key on create shipment', () => {
  it('replaying a create 5 times makes one shipment and returns the same answer each time', async () => {
    const key = randomUUID();
    const body = newShipment('Replay Five Ltd');

    const responses = [];
    for (let i = 0; i < 5; i += 1) responses.push(await create(body, key));

    expect(responses.map((res) => res.status)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(responses.map((res) => res.body.data.id)).size).toBe(1);
    expect(responses[4].body).toEqual(responses[0].body);
    expect(responses[0].headers['idempotency-replayed']).toBeUndefined();
    expect(responses[1].headers['idempotency-replayed']).toBe('true');
    expect(await countShipments('Replay Five Ltd')).toBe(1);
  });

  it('makes one shipment when the same request arrives 5 times at once', async () => {
    const key = randomUUID();
    const body = newShipment('Parallel Five Ltd');

    const responses = await Promise.all(Array.from({ length: 5 }, () => create(body, key)));

    expect(responses.map((res) => res.status)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(responses.map((res) => res.body.data.id)).size).toBe(1);
    expect(await countShipments('Parallel Five Ltd')).toBe(1);
  });

  it('treats the same body with keys in another order as the same request', async () => {
    const key = randomUUID();
    const first = await create(newShipment('Key Order Ltd'), key);
    const { origin, destination, consignee, weightKg } = newShipment('Key Order Ltd');

    const again = await create({ weightKg, consignee, destination, origin }, key);

    expect(again.status).toBe(201);
    expect(again.body.data.id).toBe(first.body.data.id);
  });

  it('refuses the same key with a different body (422) and creates nothing', async () => {
    const key = randomUUID();
    await create(newShipment('First Body Ltd'), key);

    const res = await create(newShipment('Second Body Ltd'), key);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await countShipments('Second Body Ltd')).toBe(0);
  });

  it('keeps keys per user: the same key from another user is a new request', async () => {
    const key = randomUUID();
    const body = newShipment('Two Users Ltd');

    const mine = await create(body, key, operator);
    const theirs = await create(body, key, otherOperator);

    expect(theirs.status).toBe(201);
    expect(theirs.body.data.id).not.toBe(mine.body.data.id);
    expect(await countShipments('Two Users Ltd')).toBe(2);
  });

  it('does not store a failed request, so it can be retried with the same key', async () => {
    const key = randomUUID();
    const failed = await create({ ...newShipment('Retry After Fail Ltd'), origin: 'Atlantis' }, key);
    expect(failed.status).toBe(400);

    const retried = await create(newShipment('Retry After Fail Ltd'), key);

    expect(retried.status).toBe(201);
    expect(retried.headers['idempotency-replayed']).toBeUndefined();
    expect(await countShipments('Retry After Fail Ltd')).toBe(1);
  });

  it('works without a key as before (each request creates)', async () => {
    const body = newShipment('No Key Ltd');

    await create(body);
    await create(body);

    expect(await countShipments('No Key Ltd')).toBe(2);
  });

  it('rejects a key that is not a UUID with 400', async () => {
    const res = await create(newShipment('Bad Key Ltd'), 'not-a-uuid');

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('Idempotency-Key');
    expect(await countShipments('Bad Key Ltd')).toBe(0);
  });

  it('treats a key older than 24 hours as unused', async () => {
    const key = randomUUID();
    const body = newShipment('Expired Key Ltd');
    await create(body, key);
    await query(
      "UPDATE idempotency_keys SET created_at = now() - interval '25 hours' WHERE user_id = $1 AND key = $2",
      [operator.user.id, key],
    );

    const res = await create(body, key);

    expect(res.status).toBe(201);
    expect(res.headers['idempotency-replayed']).toBeUndefined();
    expect(await countShipments('Expired Key Ltd')).toBe(2);
  });
});

describe('Idempotency-Key on add event', () => {
  it('adds one event and raises the version once when the same event is sent 3 times', async () => {
    const shipment = (await create(newShipment('Event Replay Ltd'), randomUUID())).body.data;
    const key = randomUUID();
    const body = { status: 'in_transit', location: 'Jaipur' };

    const responses = [];
    for (let i = 0; i < 3; i += 1) responses.push(await addEvent(shipment.id, body, key));

    expect(responses.map((res) => res.status)).toEqual([201, 201, 201]);
    expect(new Set(responses.map((res) => res.body.data.event.id)).size).toBe(1);
    const { rows } = await query(
      'SELECT (SELECT count(*)::int FROM shipment_events WHERE shipment_id = $1) AS events, version FROM shipments WHERE id = $1',
      [shipment.id],
    );
    expect(rows[0]).toEqual({ events: 2, version: 2 });
  });

  it('refuses a key already used for another path (422)', async () => {
    const key = randomUUID();
    const shipment = (await create(newShipment('Path Reuse Ltd'), key)).body.data;

    const res = await addEvent(shipment.id, { status: 'in_transit', location: 'Jaipur' }, key);

    expect(res.status).toBe(422);
  });
});

describe('idempotency helpers', () => {
  it('builds the same JSON and hash whatever the key order', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { y: 1, x: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[2,{"x":2,"y":1}]},"b":1}',
    );
    expect(hashRequest({ a: 1, b: 2 })).toBe(hashRequest({ b: 2, a: 1 }));
    expect(hashRequest({ a: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });

  it('removes keys older than 24 hours and keeps newer ones', async () => {
    const oldKey = randomUUID();
    const newKey = randomUUID();
    await create(newShipment('Cleanup Old Ltd'), oldKey);
    await create(newShipment('Cleanup New Ltd'), newKey);
    await query(
      "UPDATE idempotency_keys SET created_at = now() - interval '25 hours' WHERE user_id = $1 AND key = $2",
      [operator.user.id, oldKey],
    );

    await deleteExpiredKeys();

    const { rows } = await query('SELECT key FROM idempotency_keys WHERE user_id = $1 AND key = ANY($2)', [
      operator.user.id,
      [oldKey, newKey],
    ]);
    expect(rows.map((row) => row.key)).toEqual([newKey]);
  });
});
