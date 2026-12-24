// Shipment documents (IMPLEMENTATION.md E-04) against the test database and a temporary upload folder.
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const createApp = require('../src/app');
const config = require('../src/config/env');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const { createDownloadLink } = require('../src/modules/documents/downloadLinks');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16, 1)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16, 2)]);
const createdShipmentIds = [];
let operator;
let viewer;

beforeAll(async () => {
  await seedHubs(pool);
  operator = await createTestUser('operator');
  viewer = await createTestUser('viewer');
});

afterAll(async () => {
  await query('DELETE FROM shipments WHERE id = ANY($1::bigint[])', [createdShipmentIds]);
  for (const id of createdShipmentIds) {
    fs.rmSync(path.join(config.uploadDir, 'shipments', String(id)), { recursive: true, force: true });
  }
  await deleteTestUsers();
  await closePool();
});

const as = (user, req) => req.set('Authorization', user.authHeader);

async function newShipment() {
  const res = await as(operator, request(app).post('/api/shipments')).send({
    origin: 'Delhi',
    destination: 'Mumbai',
    consignee: 'Docs Test Ltd',
    weightKg: 5,
  });
  createdShipmentIds.push(res.body.data.id);
  return res.body.data.id;
}

function upload(
  shipmentId,
  bytes,
  { filename = 'invoice.pdf', contentType = 'application/pdf', user = operator } = {},
) {
  return as(user, request(app).post(`/api/shipments/${shipmentId}/documents`)).attach('file', bytes, {
    filename,
    contentType,
  });
}

// Files saved for one shipment in the test upload folder.
function filesOf(shipmentId) {
  const dir = path.join(config.uploadDir, 'shipments', String(shipmentId));
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

describe('POST /api/shipments/:id/documents', () => {
  it('stores a PDF and returns the document without its storage key', async () => {
    const id = await newShipment();

    const res = await upload(id, PDF);

    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({
      id: expect.any(Number),
      shipmentId: id,
      fileName: 'invoice.pdf',
      contentType: 'application/pdf',
      sizeBytes: PDF.length,
      kind: 'general',
      uploadedBy: { id: operator.user.id, name: operator.user.name },
      createdAt: expect.any(String),
    });
    expect(filesOf(id)).toHaveLength(1);
  });

  it.each([
    ['a JPEG', JPEG, 'photo.jpg', 'image/jpeg'],
    ['a PNG', PNG, 'scan.png', 'image/png'],
  ])('accepts %s', async (_label, bytes, filename, contentType) => {
    const id = await newShipment();

    expect((await upload(id, bytes, { filename, contentType })).status).toBe(201);
  });

  it('cleans the file name and keeps non-English letters', async () => {
    const id = await newShipment();

    const unsafe = await upload(id, PDF, { filename: '../../etc/pass<wd>.pdf' });
    const hindi = await upload(id, PDF, { filename: 'चालान.pdf' });

    expect(unsafe.body.data.fileName).toBe('pass_wd_.pdf');
    expect(hindi.body.data.fileName).toBe('चालान.pdf');
  });

  it.each([
    ['a type that is not allowed', Buffer.from('hello'), 'notes.txt', 'text/plain'],
    ['content that does not match the declared type', PNG, 'fake.pdf', 'application/pdf'],
  ])('rejects %s with 400 and saves nothing', async (_label, bytes, filename, contentType) => {
    const id = await newShipment();

    const res = await upload(id, bytes, { filename, contentType });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('file');
    expect(filesOf(id)).toHaveLength(0);
  });

  it('rejects a request without a file (400)', async () => {
    const id = await newShipment();

    const res = await as(operator, request(app).post(`/api/shipments/${id}/documents`)).send({});

    expect(res.status).toBe(400);
  });

  it('rejects a file sent in another form field (400)', async () => {
    const id = await newShipment();

    const res = await as(operator, request(app).post(`/api/shipments/${id}/documents`)).attach('document', PDF, {
      filename: 'invoice.pdf',
      contentType: 'application/pdf',
    });

    expect(res.status).toBe(400);
  });

  it('rejects a file over 5 MB with 413', async () => {
    const id = await newShipment();
    const big = Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]);

    const res = await upload(id, big);

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('returns 404 for an unknown shipment and removes the saved file', async () => {
    const res = await upload(999999999, PDF);

    expect(res.status).toBe(404);
    expect(filesOf(999999999)).toHaveLength(0);
  });

  it('allows at most 20 documents per shipment (409) and keeps no extra file', async () => {
    const id = await newShipment();
    await query(
      `INSERT INTO shipment_documents (shipment_id, file_name, content_type, size_bytes, storage_key, uploaded_by)
       SELECT $1::bigint, 'old.pdf', 'application/pdf', 10, 'shipments/' || $1::text || '/old-' || n, $2
         FROM generate_series(1, 20) AS n`,
      [id, operator.user.id],
    );

    const res = await upload(id, PDF);

    expect(res.status).toBe(409);
    expect(filesOf(id)).toHaveLength(0);
  });

  it('forbids a viewer (403)', async () => {
    const id = await newShipment();

    expect((await upload(id, PDF, { user: viewer })).status).toBe(403);
  });
});

describe('GET /api/shipments/:id/documents', () => {
  it('lists the documents newest first, also for a viewer', async () => {
    const id = await newShipment();
    await upload(id, PDF, { filename: 'first.pdf' });
    await upload(id, PNG, { filename: 'second.png', contentType: 'image/png' });

    const res = await as(viewer, request(app).get(`/api/shipments/${id}/documents`));

    expect(res.status).toBe(200);
    expect(res.body.data.map((doc) => doc.fileName)).toEqual(['second.png', 'first.pdf']);
  });

  it('returns 404 for an unknown shipment and 400 for a non-numeric id', async () => {
    expect((await as(viewer, request(app).get('/api/shipments/999999999/documents'))).status).toBe(404);
    expect((await as(viewer, request(app).get('/api/shipments/abc/documents'))).status).toBe(400);
  });
});

describe('downloads', () => {
  async function uploadedDocument() {
    const id = await newShipment();
    return (await upload(id, PDF, { filename: 'चालान 1.pdf' })).body.data;
  }

  it('gives any signed-in user a 5-minute link that downloads the file without a token', async () => {
    const doc = await uploadedDocument();

    const link = await as(viewer, request(app).get(`/api/documents/${doc.id}/download-url`));
    const file = await request(app).get(link.body.data.url).buffer(true);

    expect(link.status).toBe(200);
    expect(new Date(link.body.data.expiresAt).getTime() - Date.now()).toBeGreaterThan(4 * 60 * 1000);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['content-disposition']).toBe(
      `attachment; filename="_____ 1.pdf"; filename*=UTF-8''${encodeURIComponent('चालान 1.pdf')}`,
    );
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(file.body, PDF)).toBe(0);
  });

  it('refuses an expired or altered link (403)', async () => {
    const doc = await uploadedDocument();
    const expired = createDownloadLink(doc.id, Date.now() - 10 * 60 * 1000).url;
    const valid = createDownloadLink(doc.id).url;
    const altered = valid.replace(/signature=./, (match) => match.slice(0, -1) + (match.endsWith('0') ? '1' : '0'));

    expect((await request(app).get(expired)).status).toBe(403);
    expect((await request(app).get(altered)).status).toBe(403);
  });

  it('returns 400 for a link without its signature', async () => {
    const doc = await uploadedDocument();

    expect((await request(app).get(`/api/documents/${doc.id}/file`)).status).toBe(400);
  });

  it('returns 404 when the file is missing from storage', async () => {
    const doc = await uploadedDocument();
    fs.rmSync(path.join(config.uploadDir, 'shipments', String(doc.shipmentId)), { recursive: true });

    expect((await request(app).get(createDownloadLink(doc.id).url)).status).toBe(404);
  });

  it('returns 404 for the link of an unknown document', async () => {
    expect((await as(viewer, request(app).get('/api/documents/999999999/download-url'))).status).toBe(404);
  });
});

describe('DELETE /api/documents/:id', () => {
  it('removes the record and the file (204), then 404', async () => {
    const id = await newShipment();
    const doc = (await upload(id, PDF)).body.data;

    const res = await as(operator, request(app).delete(`/api/documents/${doc.id}`));
    const again = await as(operator, request(app).delete(`/api/documents/${doc.id}`));
    const list = await as(operator, request(app).get(`/api/shipments/${id}/documents`));

    expect(res.status).toBe(204);
    expect(again.status).toBe(404);
    expect(list.body.data).toEqual([]);
    expect(filesOf(id)).toHaveLength(0);
  });

  it('forbids a viewer (403)', async () => {
    const id = await newShipment();
    const doc = (await upload(id, PDF)).body.data;

    expect((await as(viewer, request(app).delete(`/api/documents/${doc.id}`))).status).toBe(403);
  });
});
