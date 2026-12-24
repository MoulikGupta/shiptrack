// CSV bulk import (ADVANCED_TRACK A-06): POST /api/shipments/import?dryRun=true|false
const { randomUUID } = require('node:crypto');
const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const { parseCsv } = require('../src/utils/csv');
const { addDays, todayString } = require('../src/utils/dates');
const config = require('../src/config/env');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const HEADER = 'origin,destination,consignee,weight_kg,expected_delivery_date';
const future = addDays(todayString(config.appTimezone), 10);
const yesterday = addDays(todayString(config.appTimezone), -1);
let operator;
let viewer;

beforeAll(async () => {
  await seedHubs(pool);
  operator = await createTestUser('operator');
  viewer = await createTestUser('viewer');
});

afterAll(async () => {
  await query('DELETE FROM shipments WHERE created_by = $1', [operator.user.id]);
  await deleteTestUsers();
  await closePool();
});

const csv = (...lines) => Buffer.from(`${lines.join('\r\n')}\r\n`, 'utf8');
const countMine = async () =>
  (await query('SELECT count(*)::int AS n FROM shipments WHERE created_by = $1', [operator.user.id])).rows[0].n;

function upload(file, { dryRun = 'true', user = operator, key, fileName = 'shipments.csv' } = {}) {
  const req = request(app).post(`/api/shipments/import?dryRun=${dryRun}`).set('Authorization', user.authHeader);
  if (key) req.set('Idempotency-Key', key);
  return req.attach('file', file, { filename: fileName, contentType: 'text/csv' });
}

describe('parseCsv', () => {
  it('reads quotes, doubled quotes, commas and line breaks inside quotes, CRLF and a BOM', () => {
    const text = '\uFEFFa,b\r\n"x, y","say ""hi"""\n"two\nlines",last';
    expect(parseCsv(text)).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['two\nlines', 'last'],
    ]);
  });

  it('throws on a quote that is never closed', () => {
    expect(() => parseCsv('a,"open\n')).toThrow('not closed');
  });
});

describe('dry run (dryRun=true)', () => {
  it('reports totals, every error by row and column, and writes nothing', async () => {
    const before = await countMine();
    const res = await upload(
      csv(
        HEADER,
        `Delhi,Mumbai,Acme Traders,12.5,${future}`,
        'Delhi,Atlantis,Bad Hub Ltd,3,', // unknown hub
        `Pune,Pune,Same Place,abc,${yesterday}`, // same place, bad weight
        `Chennai,Kolkata,Old Date Co,4,${yesterday}`, // date in the past
        'Delhi,Mumbai,Short row', // missing cells
      ),
    );

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ total: 5, valid: 1 });
    expect(res.body.data.errors).toEqual(
      expect.arrayContaining([
        { row: 3, field: 'destination', message: 'Destination "Atlantis" is not a known hub' },
        { row: 4, field: 'weight_kg', message: 'Weight must be a positive number' },
        { row: 5, field: 'expected_delivery_date', message: 'Expected delivery date cannot be in the past' },
        { row: 6, field: 'row', message: 'Row has 3 values; expected 5' },
      ]),
    );
    expect(res.body.data.rows[0]).toEqual({
      row: 2,
      values: {
        origin: 'Delhi',
        destination: 'Mumbai',
        consignee: 'Acme Traders',
        weight_kg: '12.5',
        expected_delivery_date: future,
      },
    });
    expect(await countMine()).toBe(before);
  });

  it('is the default when dryRun is not given', async () => {
    const res = await request(app)
      .post('/api/shipments/import')
      .set('Authorization', operator.authHeader)
      .attach('file', csv(HEADER, 'Delhi,Mumbai,Acme Traders,1,'), 'a.csv');

    expect(res.status).toBe(200);
    expect(res.body.data.valid).toBe(1);
  });

  it('accepts columns in any order and in any case, and skips blank lines', async () => {
    const res = await upload(
      csv('Consignee, ORIGIN ,destination,expected_delivery_date,weight_kg', ' Acme ,Delhi,Mumbai,,2', ',,,,', ''),
    );

    expect(res.body.data).toMatchObject({ total: 1, valid: 1, errors: [] });
    expect(res.body.data.rows[0].values).toMatchObject({ consignee: 'Acme', origin: 'Delhi', weight_kg: '2' });
  });
});

describe('import (dryRun=false)', () => {
  it('creates every shipment with its created event, in file order, and one audit entry', async () => {
    const res = await upload(csv(HEADER, `Delhi,Mumbai,First Co,10,${future}`, 'Pune,Chennai,Second Co,20.25,'), {
      dryRun: 'false',
      fileName: 'december.csv',
    });

    expect(res.status).toBe(201);
    expect(res.body.data.created).toBe(2);
    const ids = res.body.data.shipments.map((shipment) => shipment.id);
    const { rows } = await query(
      `SELECT s.consignee, s.weight_kg::float8 AS weight, s.status, s.current_location AS location,
              to_char(s.expected_delivery_date, 'YYYY-MM-DD') AS eta,
              (SELECT count(*)::int FROM shipment_events e WHERE e.shipment_id = s.id AND e.status = 'created') AS events
         FROM shipments s WHERE s.id = ANY($1) ORDER BY s.id`,
      [ids],
    );
    expect(rows).toEqual([
      { consignee: 'First Co', weight: 10, status: 'created', location: 'Delhi', eta: future, events: 1 },
      { consignee: 'Second Co', weight: 20.25, status: 'created', location: 'Pune', eta: null, events: 1 },
    ]);
    const audit = await query(
      "SELECT entity_id, after_data AS after FROM audit_logs WHERE action = 'shipment.import' AND actor_id = $1",
      [operator.user.id],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({
      entity_id: null,
      after: {
        fileName: 'december.csv',
        count: 2,
        firstShipmentNo: res.body.data.shipments[0].shipmentNo,
        lastShipmentNo: res.body.data.shipments[1].shipmentNo,
      },
    });
  });

  it('imports nothing when one row is bad (422 with the error list)', async () => {
    const before = await countMine();
    const res = await upload(
      csv(HEADER, 'Delhi,Mumbai,Good Co,1,', 'Delhi,Mumbai,Good Co,1,', 'Delhi,Nowhere,Bad Co,1,'),
      {
        dryRun: 'false',
      },
    );

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IMPORT_INVALID');
    expect(res.body.error.message).toBe('1 of 3 rows have errors; nothing was imported');
    expect(res.body.error.details).toEqual([
      { row: 4, field: 'destination', message: 'Destination "Nowhere" is not a known hub' },
    ]);
    expect(await countMine()).toBe(before);
  });

  it('imports a 1,000-row file in one go', async () => {
    const lines = Array.from({ length: 1000 }, (_, i) => `Delhi,Mumbai,Bulk Customer ${i + 1},${(i % 50) + 1},`);
    const before = await countMine();

    const res = await upload(csv(HEADER, ...lines), { dryRun: 'false' });

    expect(res.status).toBe(201);
    expect(res.body.data.created).toBe(1000);
    expect(await countMine()).toBe(before + 1000);
    const numbers = res.body.data.shipments.map((shipment) => Number(shipment.shipmentNo.replace('SHP-', '')));
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
  }, 30000);

  it('returns the first answer when the same file is sent again with the same Idempotency-Key', async () => {
    const file = csv(HEADER, 'Delhi,Mumbai,Retry Co,1,');
    const key = randomUUID();
    const first = await upload(file, { dryRun: 'false', key });
    const before = await countMine();

    const again = await upload(file, { dryRun: 'false', key });

    expect(again.status).toBe(201);
    expect(again.headers['idempotency-replayed']).toBe('true');
    expect(again.body).toEqual(first.body);
    expect(await countMine()).toBe(before);
    const other = await upload(csv(HEADER, 'Delhi,Mumbai,Other Co,1,'), { dryRun: 'false', key });
    expect(other.status).toBe(422);
    expect(other.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });
});

describe('file problems (400 / 413) and access', () => {
  it.each([
    ['an empty file', Buffer.from(''), 'The file is empty'],
    ['a header only', csv(HEADER), 'The file has no shipment rows under the header'],
    ['wrong columns', csv('from,to,name,kg,eta', 'a,b,c,1,'), 'The first row must be exactly these columns'],
    ['a missing column', csv('origin,destination,consignee,weight_kg', 'a,b,c,1'), 'The first row must be exactly'],
    ['an open quote', csv(HEADER, 'Delhi,Mumbai,"Acme,1,'), 'The file is not valid CSV: A quoted value is not closed'],
    ['non-UTF-8 text', Buffer.from([0x6f, 0x72, 0x69, 0xe9, 0x0a]), 'must be a CSV text file in UTF-8'],
    ['a binary file', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]), 'must be a CSV text file in UTF-8'],
  ])('rejects %s', async (_, file, message) => {
    const res = await upload(file);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.message).toContain(message);
    expect(res.body.error.details[0].field).toBe('file');
  });

  it('rejects more than 1,000 rows', async () => {
    const lines = Array.from({ length: 1001 }, () => 'Delhi,Mumbai,Acme,1,');
    const res = await upload(csv(HEADER, ...lines));

    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('A file can have at most 1000 shipment rows (this one has 1001)');
  });

  it('rejects a file over 1 MB with 413', async () => {
    const res = await upload(Buffer.alloc(1024 * 1024 + 1, 'a'));

    expect(res.status).toBe(413);
    expect(res.body.error.message).toBe('The CSV file must be at most 1 MB');
  });

  it('asks for a file when none is sent', async () => {
    const res = await request(app).post('/api/shipments/import').set('Authorization', operator.authHeader);

    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Choose a CSV file to import');
  });

  it('rejects an unknown dryRun value', async () => {
    const res = await upload(csv(HEADER, 'Delhi,Mumbai,Acme,1,'), { dryRun: 'yes' });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0]).toEqual({ field: 'dryRun', message: 'dryRun must be true or false' });
  });

  it('refuses viewers (403) and signed-out users (401)', async () => {
    const asViewer = await upload(csv(HEADER, 'Delhi,Mumbai,Acme,1,'), { user: viewer });
    const signedOut = await request(app).post('/api/shipments/import').attach('file', csv(HEADER), 'a.csv');

    expect(asViewer.status).toBe(403);
    expect(signedOut.status).toBe(401);
  });
});
