// Public tracking (ADVANCED_TRACK A-05): GET /api/public/track/:code, no sign-in.
const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const { normalizeCode } = require('../src/modules/tracking/service');
const { TRACK_MAX_REQUESTS } = require('../src/middleware/rateLimit');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const CONSIGNEE = 'Very Private Consignee Ltd';
const REMARKS = 'Handed to night guard Ramesh';
const CODE = /^[0-9A-HJKMNP-TV-Z]{10}$/;
let operator;
let shipment;

beforeAll(async () => {
  await seedHubs(pool);
  operator = await createTestUser('operator');
  const auth = { Authorization: operator.authHeader };
  shipment = (
    await request(app)
      .post('/api/shipments')
      .set(auth)
      .send({ origin: 'Delhi', destination: 'Mumbai', consignee: CONSIGNEE, weightKg: 777.25 })
  ).body.data;
  await request(app)
    .post(`/api/shipments/${shipment.id}/events`)
    .set(auth)
    .send({ status: 'in_transit', location: 'Jaipur', remarks: REMARKS });
});

afterAll(async () => {
  await query('DELETE FROM shipments WHERE created_by = $1', [operator.user.id]);
  await deleteTestUsers();
  await closePool();
});

const track = (code, appInstance = app) => request(appInstance).get(`/api/public/track/${code}`);

describe('GET /api/public/track/:code', () => {
  it('gives every shipment a random tracking code, shown to signed-in users', () => {
    expect(shipment.trackingCode).toMatch(CODE);
    expect(shipment.trackingCode).not.toContain(shipment.shipmentNo.replace('SHP-', ''));
  });

  it('works without signing in and returns only the public fields', async () => {
    const res = await track(shipment.trackingCode);

    expect(res.status).toBe(200);
    expect(Object.keys(res.body.data).sort()).toEqual(
      [
        'shipmentNo',
        'status',
        'origin',
        'destination',
        'expectedDeliveryDate',
        'events',
        'places',
        'proofOfDelivery',
      ].sort(),
    );
    expect(res.body.data).toMatchObject({
      shipmentNo: shipment.shipmentNo,
      status: 'in_transit',
      origin: 'Delhi',
      destination: 'Mumbai',
    });
    expect(res.body.data.events).toHaveLength(2);
    res.body.data.events.forEach((event) =>
      expect(Object.keys(event).sort()).toEqual(['eventTime', 'location', 'status']),
    );
    expect(res.body.data.events[0]).toMatchObject({ status: 'in_transit', location: 'Jaipur' });
  });

  it('never contains the consignee, weight, remarks, user names, ids or documents', async () => {
    const text = JSON.stringify((await track(shipment.trackingCode)).body);

    expect(text).not.toContain(CONSIGNEE);
    expect(text).not.toContain('777');
    expect(text).not.toContain(REMARKS);
    expect(text).not.toContain(operator.user.name);
    expect(text).not.toMatch(/"(id|consignee|weightKg|remarks|createdBy|documents|trackingCode|version)"/);
  });

  it('gives map positions for the places on the route', async () => {
    const { places } = (await track(shipment.trackingCode)).body.data;

    expect(places.map((place) => place.name).sort()).toEqual(['Delhi', 'Jaipur', 'Mumbai']);
    expect(places[0]).toEqual({ name: expect.any(String), lat: expect.any(Number), lng: expect.any(Number) });
  });

  it('accepts lower case and the look-alike letters O, I and L', async () => {
    const lower = shipment.trackingCode.toLowerCase();
    const lookAlike = shipment.trackingCode.replace(/0/g, 'O').replace(/1/g, 'I');

    expect((await track(lower)).status).toBe(200);
    expect((await track(lookAlike)).status).toBe(200);
  });

  it('sends no-store and noindex, on success and on 404', async () => {
    for (const res of [await track(shipment.trackingCode), await track('0000000000')]) {
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['x-robots-tag']).toBe('noindex');
    }
  });

  it('answers unknown, malformed and guessed codes with the same plain 404', async () => {
    const last = shipment.trackingCode.at(-1);
    const neighbour =
      shipment.trackingCode.slice(0, -1) + (last === 'Z' ? 'Y' : String.fromCharCode(last.charCodeAt(0) + 1));
    const tries = [
      neighbour,
      '0000000000',
      shipment.shipmentNo,
      String(shipment.id),
      'short',
      'UUUUUUUUUU',
      "1' OR '1'='1",
    ];

    for (const code of tries) {
      const res = await track(encodeURIComponent(code));
      expect(res.status).toBe(404);
      expect(res.body.error).toMatchObject({ code: 'NOT_FOUND', message: 'No shipment found for this tracking code' });
    }
  });

  it(`limits one IP to ${TRACK_MAX_REQUESTS} lookups a minute (429 after that)`, async () => {
    const freshApp = createApp(); // its own counter, so the other tests do not count
    for (let i = 0; i < TRACK_MAX_REQUESTS; i += 1) {
      expect((await track('0000000000', freshApp)).status).toBe(404);
    }

    const res = await track(shipment.trackingCode, freshApp);

    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('tracking codes', () => {
  it('normalises a typed code and rejects anything that cannot be one', () => {
    expect(normalizeCode(' ab0c1defgh ')).toBe('AB0C1DEFGH');
    expect(normalizeCode('ABOCIDEFGL')).toBe('AB0C1DEFG1');
    expect(normalizeCode('ABCDEFGHU1')).toBeNull(); // U is not in the alphabet
    expect(normalizeCode('ABC')).toBeNull();
  });

  it('are unique and well formed for every shipment in the database', async () => {
    const { rows } = await query(
      `SELECT count(*)::int AS n, count(DISTINCT tracking_code)::int AS distinct_codes,
              bool_and(tracking_code ~ '^[0-9A-HJKMNP-TV-Z]{10}$') AS well_formed FROM shipments`,
    );
    expect(rows[0].n).toBe(rows[0].distinct_codes);
    expect(rows[0].well_formed).toBe(true);
  });
});
