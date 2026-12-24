// Proof of delivery (ADVANCED_TRACK A-12): recipient name on the delivered event, documents marked
// kind=pod, and on the public page only "proof of delivery recorded" — never the name or the files.
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const createApp = require('../src/app');
const config = require('../src/config/env');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16, 1)]);
const RECIPIENT = 'Meera Iyer (security desk)';
const createdIds = [];
let operator;
let viewer;

beforeAll(async () => {
  await seedHubs(pool);
  operator = await createTestUser('operator');
  viewer = await createTestUser('viewer');
});

afterAll(async () => {
  await query('DELETE FROM shipments WHERE id = ANY($1::bigint[])', [createdIds]);
  for (const id of createdIds) {
    fs.rmSync(path.join(config.uploadDir, 'shipments', String(id)), { recursive: true, force: true });
  }
  await deleteTestUsers();
  await closePool();
});

const as = (user, req) => req.set('Authorization', user.authHeader);
const addEvent = (id, body, user = operator) => as(user, request(app).post(`/api/shipments/${id}/events`)).send(body);
const uploadPod = (id, { user = operator, kind = 'pod' } = {}) =>
  as(user, request(app).post(`/api/shipments/${id}/documents?kind=${kind}`)).attach('file', PNG, {
    filename: 'signature.png',
    contentType: 'image/png',
  });

/** A shipment that is out for delivery (created → in transit → out for delivery). */
async function outForDelivery() {
  const res = await as(operator, request(app).post('/api/shipments')).send({
    origin: 'Delhi',
    destination: 'Mumbai',
    consignee: 'POD Test Ltd',
    weightKg: 2,
  });
  const { id } = res.body.data;
  createdIds.push(id);
  await addEvent(id, { status: 'in_transit', location: 'Jaipur' });
  await addEvent(id, { status: 'out_for_delivery', location: 'Mumbai' });
  return res.body.data;
}

describe('recipient name on events', () => {
  it('requires it for a delivery', async () => {
    const { id } = await outForDelivery();

    const res = await addEvent(id, { status: 'delivered', location: 'Mumbai' });

    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([
      { field: 'recipientName', message: 'Recipient name is required for a delivery' },
    ]);
  });

  it('refuses it on any other event, and a name that is too short', async () => {
    const { id } = await outForDelivery();

    const other = await addEvent(id, {
      status: 'delayed',
      location: 'Mumbai',
      remarks: 'Gate closed',
      recipientName: 'Ravi',
    });
    const short = await addEvent(id, { status: 'delivered', location: 'Mumbai', recipientName: ' R ' });

    expect(other.status).toBe(400);
    expect(other.body.error.details[0]).toEqual({
      field: 'recipientName',
      message: 'Recipient name is only for a delivered event',
    });
    expect(short.body.error.details[0]).toEqual({
      field: 'recipientName',
      message: 'Recipient name must be at least 2 characters',
    });
  });

  it('is stored, returned in the timeline and kept in the audit entry', async () => {
    const { id } = await outForDelivery();

    const res = await addEvent(id, { status: 'delivered', location: 'Mumbai', recipientName: `  ${RECIPIENT}  ` });
    const detail = await as(viewer, request(app).get(`/api/shipments/${id}`));
    const { rows } = await query(
      "SELECT after_data->>'recipientName' AS name FROM audit_logs WHERE action = 'event.add' AND entity_id = $1 ORDER BY id DESC LIMIT 1",
      [id],
    );

    expect(res.status).toBe(201);
    expect(res.body.data.event.recipientName).toBe(RECIPIENT);
    expect(detail.body.data.events[0]).toMatchObject({ status: 'delivered', recipientName: RECIPIENT });
    expect(detail.body.data.events[1].recipientName).toBeNull();
    expect(rows[0].name).toBe(RECIPIENT);
  });

  it('is also guarded by the database: only a delivered event can have one', async () => {
    const { id } = await outForDelivery();

    await expect(
      query(
        `INSERT INTO shipment_events (shipment_id, status, location, recipient_name, event_time, created_by)
         VALUES ($1, 'delayed', 'Mumbai', 'Someone', now(), $2)`,
        [id, operator.user.id],
      ),
    ).rejects.toThrow(/shipment_events_recipient_only_delivered/);
  });
});

describe('proof-of-delivery documents (kind=pod)', () => {
  it('can only be added once the shipment is delivered', async () => {
    const { id } = await outForDelivery();

    const early = await uploadPod(id);
    await addEvent(id, { status: 'delivered', location: 'Mumbai', recipientName: RECIPIENT });
    const later = await uploadPod(id);
    const list = await as(viewer, request(app).get(`/api/shipments/${id}/documents`));

    expect(early.status).toBe(409);
    expect(early.body.error).toMatchObject({
      code: 'CONFLICT',
      message: 'Proof of delivery can only be added to a delivered shipment',
    });
    expect(later.status).toBe(201);
    expect(later.body.data).toMatchObject({ kind: 'pod', fileName: 'signature.png' });
    expect(list.body.data.map((doc) => doc.kind)).toEqual(['pod']);
  });

  it('defaults to general, rejects an unknown kind and refuses viewers', async () => {
    const { id } = await outForDelivery();

    const general = await uploadPod(id, { kind: 'general' });
    const unknown = await uploadPod(id, { kind: 'photo' });
    const asViewer = await uploadPod(id, { user: viewer });

    expect(general.body.data.kind).toBe('general');
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.details[0]).toEqual({ field: 'kind', message: 'kind must be general or pod' });
    expect(asViewer.status).toBe(403);
  });
});

describe('public tracking page', () => {
  it('says only whether proof of delivery was recorded, never the name or the file', async () => {
    const shipment = await outForDelivery();
    const track = () => request(app).get(`/api/public/track/${shipment.trackingCode}`);

    const before = await track();
    await addEvent(shipment.id, { status: 'delivered', location: 'Mumbai', recipientName: RECIPIENT });
    await uploadPod(shipment.id);
    const after = await track();

    expect(before.body.data.proofOfDelivery).toBe(false);
    expect(after.body.data.proofOfDelivery).toBe(true);
    const text = JSON.stringify(after.body);
    expect(text).not.toContain('Meera');
    expect(text).not.toContain('signature.png');
    expect(text).not.toMatch(/recipient|document|storage/i);
  });
});
