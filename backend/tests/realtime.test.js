// Live updates (ADVANCED_TRACK A-10): single-use stream tickets, the text/event-stream endpoint and
// Postgres NOTIFY from the write paths (only committed changes are announced).
const http = require('node:http');
const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const hub = require('../src/modules/realtime/hub');
const { TICKET_TTL_MS } = require('../src/modules/realtime/tickets');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const createdIds = [];
let server;
let operator;
let viewer;

beforeAll(async () => {
  await seedHubs(pool);
  operator = await createTestUser('operator');
  viewer = await createTestUser('viewer');
  server = app.listen(0);
});

afterAll(async () => {
  await hub.stop();
  await new Promise((resolve) => server.close(resolve));
  await query('DELETE FROM shipments WHERE id = ANY($1::bigint[])', [createdIds]);
  await deleteTestUsers();
  await closePool();
});

const as = (user, req) => req.set('Authorization', user.authHeader);
const ticketFor = async (user) => (await as(user, request(app).post('/api/stream/ticket'))).body.data.ticket;

/** One Server-Sent Events block ("event: x\ndata: {...}") as { type, data }, or null for a comment. */
function parseBlock(block) {
  const type = /^event: (.+)$/m.exec(block)?.[1];
  const data = /^data: (.+)$/m.exec(block)?.[1];
  return type ? { type, data: JSON.parse(data) } : null;
}

/**
 * Opens the stream like a browser would and resolves once the server says ": connected".
 * @returns {Promise<{ status, headers, events: object[], next: Function, close: Function }>}
 */
function openStream(ticket) {
  return new Promise((resolve, reject) => {
    const { port } = server.address();
    const req = http.get(`http://127.0.0.1:${port}/api/stream?ticket=${ticket}`, (res) => {
      const stream = { status: res.statusCode, headers: res.headers, events: [], body: '', close: () => req.destroy() };
      // Waits until an event matching `match` arrives (or fails after `ms`).
      stream.next = (match, ms = 2000) =>
        new Promise((done, fail) => {
          const started = Date.now();
          const check = () => {
            const found = stream.events.find(match);
            if (found) done(found);
            else if (Date.now() - started > ms) fail(new Error('No matching live update arrived'));
            else setTimeout(check, 20);
          };
          check();
        });
      let buffer = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        stream.body += chunk;
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (block === ': connected') resolve(stream);
          const event = parseBlock(block);
          if (event) stream.events.push(event);
        }
      });
      if (res.statusCode !== 200) res.on('end', () => resolve(stream));
    });
    req.on('error', reject);
  });
}

async function newShipment(consignee = 'Live Update Co') {
  const res = await as(operator, request(app).post('/api/shipments')).send({
    origin: 'Delhi',
    destination: 'Mumbai',
    consignee,
    weightKg: 3,
  });
  createdIds.push(res.body.data.id);
  return res.body.data;
}

describe('POST /api/stream/ticket', () => {
  it('gives any signed-in role a ticket that is valid for 30 seconds', async () => {
    const res = await as(viewer, request(app).post('/api/stream/ticket'));

    expect(res.status).toBe(201);
    expect(res.body.data.ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const msLeft = Date.parse(res.body.data.expiresAt) - Date.now();
    expect(msLeft).toBeGreaterThan(TICKET_TTL_MS - 5000);
    expect(msLeft).toBeLessThanOrEqual(TICKET_TTL_MS);
  });

  it('needs a signed-in user', async () => {
    expect((await request(app).post('/api/stream/ticket')).status).toBe(401);
  });
});

describe('GET /api/stream', () => {
  it('opens an event stream that a proxy will not buffer', async () => {
    const stream = await openStream(await ticketFor(viewer));

    expect(stream.status).toBe(200);
    expect(stream.headers['content-type']).toBe('text/event-stream; charset=utf-8');
    expect(stream.headers['cache-control']).toBe('no-cache, no-transform');
    expect(stream.headers['x-accel-buffering']).toBe('no');
    stream.close();
  });

  it('accepts a ticket only once', async () => {
    const ticket = await ticketFor(viewer);
    const first = await openStream(ticket);

    const second = await openStream(ticket);

    expect(second.status).toBe(401);
    expect(JSON.parse(second.body).error.message).toBe('Stream ticket is invalid or expired');
    first.close();
  });

  it('refuses a missing, malformed, unknown or expired ticket', async () => {
    const expired = await ticketFor(viewer);
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + TICKET_TTL_MS + 1);
    const late = await openStream(expired);
    jest.restoreAllMocks();

    expect((await request(app).get('/api/stream')).status).toBe(400);
    expect((await request(app).get('/api/stream?ticket=short')).status).toBe(400);
    expect((await openStream('A'.repeat(43))).status).toBe(401);
    expect(late.status).toBe(401);
  });

  it('refuses the ticket of a user deactivated in the meantime', async () => {
    const user = await createTestUser('viewer');
    const ticket = await ticketFor(user);
    await query('UPDATE users SET is_active = false WHERE id = $1', [user.user.id]);

    expect((await openStream(ticket)).status).toBe(401);
  });
});

describe('live updates from changes', () => {
  it('tells every open stream (viewers too) about a new shipment, an edit and an event within 2 s', async () => {
    const watcher = await openStream(await ticketFor(viewer));
    const other = await openStream(await ticketFor(operator));

    const shipment = await newShipment();
    await as(operator, request(app).put(`/api/shipments/${shipment.id}`)).send({ version: 1, consignee: 'Renamed Co' });
    await as(operator, request(app).post(`/api/shipments/${shipment.id}/events`)).send({
      status: 'in_transit',
      location: 'Jaipur',
    });

    const forShipment = (type) => (event) => event.type === type && event.data.shipmentId === shipment.id;
    const created = await watcher.next(forShipment('shipment.created'));
    await watcher.next(forShipment('shipment.updated'));
    const added = await watcher.next(forShipment('event.added'));
    await other.next(forShipment('event.added'));

    expect(created.data).toEqual({
      apiKeyId: null, // A-15: set only when a partner's key made the change
      type: 'shipment.created',
      shipmentId: shipment.id,
      shipmentNo: shipment.shipmentNo,
      status: 'created',
      actorId: operator.user.id,
      actorName: operator.user.name,
    });
    expect(added.data.status).toBe('in_transit');
    // Minimal payload: nothing private travels to every browser.
    expect(JSON.stringify(watcher.events)).not.toMatch(/Renamed Co|Live Update Co|Jaipur/);
    watcher.close();
    other.close();
  });

  it('announces nothing for a refused change or an idempotent replay', async () => {
    const shipment = await newShipment('Quiet Co');
    const watcher = await openStream(await ticketFor(viewer));
    const key = '5b7f8f8e-0b5a-4a43-9b1e-3d2f6a1c9e01';
    const send = (body) =>
      as(operator, request(app).post(`/api/shipments/${shipment.id}/events`))
        .set('Idempotency-Key', key)
        .send(body);

    const refused = await as(operator, request(app).post(`/api/shipments/${shipment.id}/events`)).send({
      status: 'delivered',
      location: 'Mumbai',
      recipientName: 'Nobody',
    });
    await send({ status: 'in_transit', location: 'Jaipur' });
    await send({ status: 'in_transit', location: 'Jaipur' }); // replay
    await watcher.next((event) => event.type === 'event.added' && event.data.shipmentId === shipment.id);
    await new Promise((resolve) => setTimeout(resolve, 300)); // time for a wrong extra event to arrive

    expect(refused.status).toBe(409);
    const mine = watcher.events.filter((event) => event.data.shipmentId === shipment.id);
    expect(mine.map((event) => event.type)).toEqual(['event.added']);
    watcher.close();
  });

  it('forgets a stream when the browser goes away', async () => {
    const stream = await openStream(await ticketFor(viewer));
    const before = hub.streamCount();

    stream.close();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(hub.streamCount()).toBe(before - 1);
  });
});
