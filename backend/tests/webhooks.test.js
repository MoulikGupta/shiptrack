// Outbound webhooks (ADVANCED_TRACK A-14): endpoint admin, the transactional outbox, the worker's
// retries and dead-lettering, and redelivery. The network is replaced by a fake `send`.
const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const worker = require('../src/modules/webhooks/worker');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const URL_OK = 'https://hooks.partner.example/shiptrack';
const shipmentIds = [];
let admin;
let operator;

beforeAll(async () => {
  await seedHubs(pool);
  admin = await createTestUser('admin');
  operator = await createTestUser('operator');
});

afterEach(async () => {
  // Endpoints (and their queues) live only for one test, so other tests' changes are never queued.
  await query('DELETE FROM webhook_endpoints WHERE created_by = $1', [admin.user.id]);
});

afterAll(async () => {
  await query('DELETE FROM shipments WHERE id = ANY($1::bigint[])', [shipmentIds]);
  await deleteTestUsers();
  await closePool();
});

const asAdmin = (req) => req.set('Authorization', admin.authHeader);
const createEndpoint = (body) => asAdmin(request(app).post('/api/webhooks')).send(body);

async function newShipment() {
  const res = await request(app)
    .post('/api/shipments')
    .set('Authorization', operator.authHeader)
    .send({ origin: 'Delhi', destination: 'Mumbai', consignee: 'Webhook Co', weightKg: 2 });
  shipmentIds.push(res.body.data.id);
  return res.body.data;
}

async function outboxFor(endpointId) {
  const { rows } = await query(
    `SELECT id::int, event_type, payload, status, attempts, next_attempt_at, last_error
       FROM outbox WHERE endpoint_id = $1 ORDER BY id`,
    [endpointId],
  );
  return rows;
}

/** A fake network: records what would be sent and answers with the given status codes in turn. */
function fakeSend(...statusCodes) {
  const calls = [];
  const send = async (delivery) => {
    calls.push(delivery);
    const code = statusCodes.length > 1 ? statusCodes.shift() : statusCodes[0];
    if (code instanceof Error) throw code;
    return { statusCode: code };
  };
  return { send, calls };
}

// Makes every pending row due now, as if the back-off time had passed.
const makeDue = () => query("UPDATE outbox SET next_attempt_at = now() WHERE status = 'pending'");

describe('endpoint admin', () => {
  it('creates an endpoint and shows the signing secret once', async () => {
    const res = await createEndpoint({ url: URL_OK, events: ['event.added'] });
    const list = await asAdmin(request(app).get('/api/webhooks'));

    expect(res.status).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toMatchObject({ url: URL_OK, events: ['event.added'], isActive: true, pendingCount: 0 });
    expect(res.body.data.secret).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(list.body)).not.toContain(res.body.data.secret);
  });

  it.each([
    ['an http URL', { url: 'http://hooks.partner.example/x', events: ['event.added'] }, 'url'],
    ['a private address', { url: 'https://10.0.0.8/x', events: ['event.added'] }, 'url'],
    ['localhost', { url: 'https://localhost/x', events: ['event.added'] }, 'url'],
    ['no events', { url: URL_OK, events: [] }, 'events'],
    ['an unknown event', { url: URL_OK, events: ['user.created'] }, 'events.0'],
  ])('rejects %s (400)', async (_, body, field) => {
    const res = await createEndpoint(body);

    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });

  it('turns an endpoint off and changes its events, logging only what changed', async () => {
    const { body } = await createEndpoint({ url: URL_OK, events: ['event.added'] });

    const res = await asAdmin(request(app).patch(`/api/webhooks/${body.data.id}`)).send({
      isActive: false,
      events: ['event.added', 'shipment.created'],
    });
    const { rows } = await query(
      "SELECT before_data, after_data FROM audit_logs WHERE action = 'webhook.update' AND entity_id = $1",
      [body.data.id],
    );

    expect(res.body.data).toMatchObject({ isActive: false, events: ['event.added', 'shipment.created'] });
    expect(rows[0].before_data).toEqual({ isActive: true, events: ['event.added'] });
  });

  it('deletes an endpoint with its queue, and answers 404 afterwards', async () => {
    const { body } = await createEndpoint({ url: URL_OK, events: ['shipment.created'] });
    await newShipment();

    const removed = await asAdmin(request(app).delete(`/api/webhooks/${body.data.id}`));
    const again = await asAdmin(request(app).delete(`/api/webhooks/${body.data.id}`));

    expect(removed.status).toBe(204);
    expect(again.status).toBe(404);
    expect(await outboxFor(body.data.id)).toEqual([]);
  });

  it('refuses operators (403)', async () => {
    const res = await request(app)
      .post('/api/webhooks')
      .set('Authorization', operator.authHeader)
      .send({ url: URL_OK, events: ['event.added'] });

    expect(res.status).toBe(403);
  });
});

describe('transactional outbox', () => {
  it('queues a committed change for active endpoints that want that event, and only those', async () => {
    const wanted = (await createEndpoint({ url: URL_OK, events: ['shipment.created'] })).body.data;
    const other = (await createEndpoint({ url: URL_OK, events: ['event.added'] })).body.data;
    const off = (await createEndpoint({ url: URL_OK, events: ['shipment.created'] })).body.data;
    await asAdmin(request(app).patch(`/api/webhooks/${off.id}`)).send({ isActive: false });

    const shipment = await newShipment();

    const queued = await outboxFor(wanted.id);
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ event_type: 'shipment.created', status: 'pending', attempts: 0 });
    expect(queued[0].payload).toEqual({ shipmentId: shipment.id, shipmentNo: shipment.shipmentNo, status: 'created' });
    expect(await outboxFor(other.id)).toEqual([]);
    expect(await outboxFor(off.id)).toEqual([]);
  });

  it('queues nothing for a refused change', async () => {
    const endpoint = (await createEndpoint({ url: URL_OK, events: ['event.added'] })).body.data;
    const shipment = await newShipment();

    const refused = await request(app)
      .post(`/api/shipments/${shipment.id}/events`)
      .set('Authorization', operator.authHeader)
      .send({ status: 'delivered', location: 'Mumbai', recipientName: 'Asha Rao' }); // created → delivered

    expect(refused.status).toBe(409);
    expect(await outboxFor(endpoint.id)).toEqual([]);
  });
});

describe('worker', () => {
  it('sends a signed POST and marks it delivered', async () => {
    const endpoint = (await createEndpoint({ url: URL_OK, events: ['shipment.created'] })).body.data;
    const shipment = await newShipment();
    const { send, calls } = fakeSend(204);

    await worker.runOnce({ send });

    const [row] = await outboxFor(endpoint.id);
    expect(row.status).toBe('delivered');
    const call = calls.find((c) => c.deliveryId === row.id);
    expect(call).toMatchObject({ url: URL_OK, secret: endpoint.secret, eventType: 'shipment.created' });
    const body = JSON.parse(call.body);
    expect(body).toMatchObject({ id: String(row.id), type: 'shipment.created', data: { shipmentId: shipment.id } });
    // The signature header itself is made by sender.signBody (tested in webhookGuard.test.js).
  });

  it('retries a failure after 30 s, doubling the wait, and logs every attempt', async () => {
    const endpoint = (await createEndpoint({ url: URL_OK, events: ['shipment.created'] })).body.data;
    await newShipment();
    const { send } = fakeSend(503, new Error('socket hang up'), 200);

    await worker.runOnce({ send });
    const [afterFirst] = await outboxFor(endpoint.id);
    await makeDue();
    await worker.runOnce({ send });
    const [afterSecond] = await outboxFor(endpoint.id);
    await makeDue();
    await worker.runOnce({ send });
    const [final] = await outboxFor(endpoint.id);
    const { rows: attempts } = await query(
      'SELECT attempt, status_code, error FROM webhook_deliveries WHERE outbox_id = $1 ORDER BY attempt',
      [final.id],
    );

    expect(afterFirst).toMatchObject({ status: 'pending', attempts: 1, last_error: 'Receiver answered HTTP 503' });
    const waitSeconds = (new Date(afterFirst.next_attempt_at) - Date.now()) / 1000;
    expect(waitSeconds).toBeGreaterThan(20);
    expect(waitSeconds).toBeLessThanOrEqual(30);
    expect(afterSecond).toMatchObject({ attempts: 2, last_error: 'socket hang up' });
    expect(final).toMatchObject({ status: 'delivered', attempts: 3, last_error: null });
    expect(attempts).toEqual([
      { attempt: 1, status_code: 503, error: 'Receiver answered HTTP 503' },
      { attempt: 2, status_code: null, error: 'socket hang up' },
      { attempt: 3, status_code: 200, error: null },
    ]);
  });

  it(`gives up after ${worker.MAX_ATTEMPTS} attempts`, async () => {
    const endpoint = (await createEndpoint({ url: URL_OK, events: ['shipment.created'] })).body.data;
    await newShipment();
    const { send } = fakeSend(500);

    for (let i = 0; i < worker.MAX_ATTEMPTS; i += 1) {
      await worker.runOnce({ send });
      await makeDue();
    }

    expect((await outboxFor(endpoint.id))[0]).toMatchObject({ status: 'dead', attempts: worker.MAX_ATTEMPTS });
    expect(worker.retryDelaySeconds(1)).toBe(30);
    expect(worker.retryDelaySeconds(7)).toBe(30 * 64);
    expect(worker.retryDelaySeconds(8)).toBeNull();
  });

  it('never hands the same delivery to two workers running at once (SKIP LOCKED)', async () => {
    const endpoint = (await createEndpoint({ url: URL_OK, events: ['shipment.created'] })).body.data;
    await newShipment();
    await newShipment();
    const { send, calls } = fakeSend(200);

    await Promise.all([worker.runOnce({ send }), worker.runOnce({ send }), worker.runOnce({ send })]);

    const ids = (await outboxFor(endpoint.id)).map((row) => row.id);
    expect(
      calls
        .filter((c) => ids.includes(c.deliveryId))
        .map((c) => c.deliveryId)
        .sort(),
    ).toEqual(ids);
  });

  it('does not send to an endpoint that was turned off after the change was queued', async () => {
    const endpoint = (await createEndpoint({ url: URL_OK, events: ['shipment.created'] })).body.data;
    await newShipment();
    await asAdmin(request(app).patch(`/api/webhooks/${endpoint.id}`)).send({ isActive: false });
    const { send, calls } = fakeSend(200);

    await worker.runOnce({ send });

    expect(calls.filter((c) => c.url === URL_OK && c.secret === endpoint.secret)).toEqual([]);
    expect((await outboxFor(endpoint.id))[0]).toMatchObject({ attempts: 1, last_error: 'Endpoint is turned off' });
  });
});

describe('deliveries and redelivery', () => {
  it('lists deliveries newest first and queues a failed one again', async () => {
    const endpoint = (await createEndpoint({ url: URL_OK, events: ['shipment.created'] })).body.data;
    await newShipment();
    await query("UPDATE outbox SET status = 'dead', attempts = 8, last_error = 'gone' WHERE endpoint_id = $1", [
      endpoint.id,
    ]);

    const list = await asAdmin(request(app).get(`/api/webhooks/${endpoint.id}/deliveries`));
    const deliveryId = list.body.data[0].id;
    const redeliver = await asAdmin(request(app).post(`/api/webhooks/deliveries/${deliveryId}/redeliver`));
    const again = await asAdmin(request(app).post(`/api/webhooks/deliveries/${deliveryId}/redeliver`));

    expect(list.body.meta.total).toBe(1);
    expect(list.body.data[0]).toMatchObject({ eventType: 'shipment.created', status: 'dead', lastError: 'gone' });
    expect(redeliver.status).toBe(200);
    expect(redeliver.body.data).toMatchObject({ status: 'pending', attempts: 0, lastError: null });
    expect(again.status).toBe(409);
  });

  it('answers 404 for unknown endpoints and deliveries', async () => {
    expect((await asAdmin(request(app).get('/api/webhooks/999999999/deliveries'))).status).toBe(404);
    expect((await asAdmin(request(app).post('/api/webhooks/deliveries/999999999/redeliver'))).status).toBe(404);
  });
});
