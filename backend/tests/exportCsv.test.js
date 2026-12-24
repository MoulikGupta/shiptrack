// GET /api/shipments/export.csv (IMPLEMENTATION.md E-05) against the test database.
const request = require('supertest');
const createApp = require('../src/app');
const config = require('../src/config/env');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const { todayString, addDays } = require('../src/utils/dates');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const HEADER = 'shipment_no,origin,destination,consignee,weight_kg,status,expected_delivery_date,created_by,created_at';
// Every shipment in this file has this text in its consignee, so the export can filter on it.
const MARKER = `csvtest${Date.now()}`;
const createdIds = [];
let admin;

beforeAll(async () => {
  await seedHubs(pool);
  admin = await createTestUser('admin');
});

afterAll(async () => {
  await query('DELETE FROM shipments WHERE id = ANY($1::bigint[])', [createdIds]);
  await deleteTestUsers();
  await closePool();
});

async function createShipment(consignee, weightKg = 12.5) {
  const res = await request(app)
    .post('/api/shipments')
    .set('Authorization', admin.authHeader)
    .send({
      origin: 'Delhi',
      destination: 'Mumbai',
      consignee,
      weightKg,
      expectedDeliveryDate: addDays(todayString(config.appTimezone), 3),
    });
  expect(res.status).toBe(201);
  createdIds.push(res.body.data.id);
  return res.body.data;
}

const exportCsv = (queryString, user = admin) =>
  request(app).get(`/api/shipments/export.csv?${queryString}`).set('Authorization', user.authHeader);

// Splits the CSV text into lines (CRLF) without the empty one after the last CRLF.
const linesOf = (text) => text.split('\r\n').slice(0, -1);

describe('GET /api/shipments/export.csv', () => {
  it('returns a CSV download of the filtered shipments with the spec columns', async () => {
    const shipment = await createShipment(`Ravi ${MARKER}`);

    const res = await exportCsv(`q=${MARKER}`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="shipments-\d{4}-\d{2}-\d{2}\.csv"$/);
    const lines = linesOf(res.text);
    expect(lines[0]).toBe(HEADER);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe(
      [
        shipment.shipmentNo,
        'Delhi',
        'Mumbai',
        `Ravi ${MARKER}`,
        '12.50',
        'created',
        shipment.expectedDeliveryDate,
        admin.user.name,
        shipment.createdAt,
      ].join(','),
    );
  });

  it('neutralises formulas and quotes commas and quotes in cells', async () => {
    await createShipment(`=HYPERLINK("x", ${MARKER})`);

    const res = await exportCsv(`q=${encodeURIComponent(`HYPERLINK("x", ${MARKER}`)}`);

    expect(linesOf(res.text)[1]).toContain(`,"'=HYPERLINK(""x"", ${MARKER})",`);
  });

  it('uses the list filters and sort, without pagination', async () => {
    const sortMarker = `${MARKER}sort`;
    await createShipment(`Bina ${sortMarker}`);
    await createShipment(`Asha ${sortMarker}`);
    await createShipment(`Chen ${sortMarker}`);

    const res = await exportCsv(`q=${sortMarker}&status=created&sortBy=consignee&sortDir=asc&pageSize=1`);

    const consignees = linesOf(res.text)
      .slice(1)
      .map((line) => line.split(',')[3]);
    expect(consignees).toEqual([`Asha ${sortMarker}`, `Bina ${sortMarker}`, `Chen ${sortMarker}`]);
  });

  it('streams more rows than one cursor batch (500)', async () => {
    const bulkMarker = `${MARKER}bulk`;
    // Inserted directly: 1,200 API calls would make the test slow. Events are not needed here.
    const { rows } = await query(
      `INSERT INTO shipments (origin, destination, consignee, weight_kg, current_location, created_by)
       SELECT 'Delhi', 'Mumbai', $1 || ' ' || n, 1, 'Delhi', $2 FROM generate_series(1, 1200) AS n
       RETURNING id::int AS id`,
      [bulkMarker, admin.user.id],
    );
    createdIds.push(...rows.map((row) => row.id));

    const res = await exportCsv(`q=${bulkMarker}`);

    expect(linesOf(res.text)).toHaveLength(1 + 1200);
  });

  it('returns only the header when nothing matches', async () => {
    const res = await exportCsv(`q=${MARKER}nothing`);

    expect(res.status).toBe(200);
    expect(res.text).toBe(`${HEADER}\r\n`);
  });

  it('rejects an unknown status with 400 JSON', async () => {
    const res = await exportCsv('status=lost');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it.each(['operator', 'viewer'])('is forbidden for %s (403)', async (role) => {
    const user = await createTestUser(role);

    expect((await exportCsv('', user)).status).toBe(403);
  });

  it('needs a token (401)', async () => {
    expect((await request(app).get('/api/shipments/export.csv')).status).toBe(401);
  });
});
