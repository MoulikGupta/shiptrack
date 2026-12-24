// Audit log (ADVANCED_TRACK A-02): one entry per change, none for a rolled-back change, no secrets,
// and the admin-only GET /api/audit-logs.
const { randomUUID } = require('node:crypto');
const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const { changedFields, redact } = require('../src/modules/audit/service');
const { createTestUser, deleteTestUsers, TEST_PASSWORD } = require('./helpers/auth');

const app = createApp();
const PDF = Buffer.from('%PDF-1.4\n%%EOF\n');
let admin;
let operator;
let viewer;
const createdShipmentIds = [];

beforeAll(async () => {
  await seedHubs(pool);
  admin = await createTestUser('admin');
  operator = await createTestUser('operator');
  viewer = await createTestUser('viewer');
});

afterAll(async () => {
  await query('DELETE FROM shipments WHERE id = ANY($1::bigint[])', [createdShipmentIds]);
  await query('DELETE FROM users WHERE email LIKE $1', ['audit.%@test.local']);
  await deleteTestUsers();
  await closePool();
});

const as = (user, req) => req.set('Authorization', user.authHeader);

async function entriesFor(entityType, entityId) {
  const { rows } = await query(
    `SELECT action, actor_id::int AS "actorId", before_data AS before, after_data AS after, request_id AS "requestId"
       FROM audit_logs WHERE entity_type = $1 AND entity_id = $2 ORDER BY id`,
    [entityType, entityId],
  );
  return rows;
}

async function newShipment(consignee = 'Audit Test Co', key) {
  const req = as(operator, request(app).post('/api/shipments'));
  if (key) req.set('Idempotency-Key', key);
  const res = await req.send({ origin: 'Delhi', destination: 'Mumbai', consignee, weightKg: 4 });
  if (res.status === 201) createdShipmentIds.push(res.body.data.id);
  return res;
}

const uniqueEmail = () => `audit.${randomUUID()}@test.local`;

describe('audit entries for users', () => {
  it('records user.create once, with the actor and request id, and never the password', async () => {
    const res = await as(admin, request(app).post('/api/users')).send({
      name: 'Audit Person',
      email: uniqueEmail(),
      password: 'Very-Secret-Pass1',
      role: 'viewer',
    });

    const entries = await entriesFor('user', res.body.data.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ action: 'user.create', actorId: admin.user.id });
    expect(entries[0].requestId).toBe(res.headers['x-request-id']);
    expect(entries[0].after).toMatchObject({ name: 'Audit Person', role: 'viewer' });
    expect(JSON.stringify(entries[0])).not.toMatch(/Very-Secret-Pass1|password|hash/i);
  });

  it('records role change, deactivate, reactivate and rename as separate named actions', async () => {
    const created = await as(admin, request(app).post('/api/users')).send({
      name: 'Audit Target',
      email: uniqueEmail(),
      password: 'Another-Pass-123',
      role: 'viewer',
    });
    const id = created.body.data.id;
    const patch = (body) => as(admin, request(app).patch(`/api/users/${id}`)).send(body);

    await patch({ role: 'operator' });
    await patch({ isActive: false });
    await patch({ isActive: true });
    await patch({ name: 'Audit Target Renamed' });

    const entries = await entriesFor('user', id);
    expect(entries.map((entry) => entry.action)).toEqual([
      'user.create',
      'user.role_change',
      'user.deactivate',
      'user.reactivate',
      'user.update',
    ]);
    expect(entries[1]).toMatchObject({ before: { role: 'viewer' }, after: { role: 'operator' } });
    expect(entries[4]).toMatchObject({ before: { name: 'Audit Target' }, after: { name: 'Audit Target Renamed' } });
  });

  it('records nothing when the change is refused (duplicate email rolls back)', async () => {
    const email = uniqueEmail();
    await as(admin, request(app).post('/api/users')).send({
      name: 'Dup One',
      email,
      password: 'Pass-word-123',
      role: 'viewer',
    });
    const before = (await query("SELECT count(*)::int AS n FROM audit_logs WHERE action = 'user.create'")).rows[0].n;

    const res = await as(admin, request(app).post('/api/users')).send({
      name: 'Dup Two',
      email,
      password: 'Pass-word-123',
      role: 'viewer',
    });

    expect(res.status).toBe(409);
    const after = (await query("SELECT count(*)::int AS n FROM audit_logs WHERE action = 'user.create'")).rows[0].n;
    expect(after).toBe(before);
  });

  it('records a failed sign-in with a reason, linked to a known account, without the typed values', async () => {
    const wrong = await request(app)
      .post('/api/auth/login')
      .send({ email: viewer.user.email, password: 'Wrong-pass-1' });
    expect(wrong.status).toBe(401);

    const entries = await entriesFor('user', viewer.user.id);
    expect(entries.at(-1)).toMatchObject({
      action: 'auth.login_failed',
      actorId: null,
      after: { reason: 'wrong_password' },
    });
    expect(JSON.stringify(entries)).not.toMatch(/Wrong-pass-1|@test\.local/);
  });

  it('records a sign-in with an unknown email without storing that email', async () => {
    const email = `nobody.${randomUUID()}@test.local`;

    await request(app).post('/api/auth/login').send({ email, password: TEST_PASSWORD });

    const { rows } = await query(
      "SELECT after_data AS after FROM audit_logs WHERE action = 'auth.login_failed' AND entity_id IS NULL ORDER BY id DESC LIMIT 1",
    );
    expect(rows[0].after).toEqual({ reason: 'unknown_email' });
    const { rows: leaks } = await query('SELECT count(*)::int AS n FROM audit_logs WHERE after_data::text LIKE $1', [
      `%${email}%`,
    ]);
    expect(leaks[0].n).toBe(0);
  });
});

describe('audit entries for shipments', () => {
  it('records shipment.create once, even when the request is replayed with its Idempotency-Key', async () => {
    const key = randomUUID();
    const first = await newShipment('Audit Replay Co', key);
    await newShipment('Audit Replay Co', key);

    const entries = await entriesFor('shipment', first.body.data.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ action: 'shipment.create', actorId: operator.user.id });
    expect(entries[0].after).toMatchObject({ consignee: 'Audit Replay Co', status: 'created', version: 1 });
    expect(entries[0].after.events).toBeUndefined();
  });

  it('records shipment.update with only the changed fields and the versions', async () => {
    const { id } = (await newShipment('Audit Edit Co')).body.data;

    await as(operator, request(app).put(`/api/shipments/${id}`)).send({ version: 1, consignee: 'Audit Edited Co' });

    const update = (await entriesFor('shipment', id)).find((entry) => entry.action === 'shipment.update');
    expect(update.before).toEqual({ consignee: 'Audit Edit Co', version: 1 });
    expect(update.after).toEqual({ consignee: 'Audit Edited Co', version: 2 });
  });

  it('records nothing for an edit that is refused (stale version or locked field)', async () => {
    const { id } = (await newShipment('Audit Refused Co')).body.data;

    const stale = await as(operator, request(app).put(`/api/shipments/${id}`)).send({ version: 9, consignee: 'X Co' });
    const locked = await as(operator, request(app).post(`/api/shipments/${id}/events`)).send({
      status: 'delivered',
      location: 'Mumbai',
      recipientName: 'R. Kumar',
    });

    expect(stale.status).toBe(409);
    expect(locked.status).toBe(409);
    expect((await entriesFor('shipment', id)).map((entry) => entry.action)).toEqual(['shipment.create']);
  });

  it('records event.add against the shipment, with the status before and after', async () => {
    const { id } = (await newShipment('Audit Event Co')).body.data;

    await as(operator, request(app).post(`/api/shipments/${id}/events`)).send({
      status: 'in_transit',
      location: 'Jaipur',
      remarks: 'Left the hub',
    });

    const event = (await entriesFor('shipment', id)).find((entry) => entry.action === 'event.add');
    expect(event.before).toEqual({ status: 'created' });
    expect(event.after).toMatchObject({ status: 'in_transit', location: 'Jaipur', remarks: 'Left the hub' });
  });

  it('records document upload and delete against the shipment, without the storage key', async () => {
    const { id } = (await newShipment('Audit Document Co')).body.data;
    const upload = await as(operator, request(app).post(`/api/shipments/${id}/documents`)).attach('file', PDF, {
      filename: 'proof.pdf',
      contentType: 'application/pdf',
    });
    await as(operator, request(app).delete(`/api/documents/${upload.body.data.id}`));

    const entries = (await entriesFor('shipment', id)).filter((entry) => entry.action.startsWith('document.'));
    expect(entries.map((entry) => entry.action)).toEqual(['document.upload', 'document.delete']);
    expect(entries[0].after).toEqual({
      documentId: upload.body.data.id,
      fileName: 'proof.pdf',
      contentType: 'application/pdf',
      sizeBytes: PDF.length,
      kind: 'general',
    });
    expect(entries[1].before).toEqual(entries[0].after);
    expect(JSON.stringify(entries)).not.toMatch(/storage|shipments\//i);
  });
});

describe('GET /api/audit-logs', () => {
  it('lists entries newest first with the actor, filtered by entity', async () => {
    const { id } = (await newShipment('Audit List Co')).body.data;
    await as(operator, request(app).post(`/api/shipments/${id}/events`)).send({
      status: 'in_transit',
      location: 'Jaipur',
    });

    const res = await as(admin, request(app).get(`/api/audit-logs?entityType=shipment&entityId=${id}`));

    expect(res.status).toBe(200);
    expect(res.body.data.map((entry) => entry.action)).toEqual(['event.add', 'shipment.create']);
    expect(res.body.data[0]).toMatchObject({
      entityType: 'shipment',
      entityId: id,
      actor: { id: operator.user.id, name: operator.user.name },
    });
    expect(res.body.data[0].requestId).toEqual(expect.any(String));
    expect(res.body.data[0].ip).toEqual(expect.any(String));
    expect(res.body.meta).toMatchObject({ page: 1, pageSize: 20, total: 2, totalPages: 1 });
  });

  it('filters by action and actor, and pages', async () => {
    await newShipment('Audit Page Co 1');
    await newShipment('Audit Page Co 2');

    const res = await as(
      admin,
      request(app).get(`/api/audit-logs?action=shipment.create&actorId=${operator.user.id}&pageSize=1&page=2`),
    );

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ action: 'shipment.create', actor: { id: operator.user.id } });
    expect(res.body.meta.total).toBeGreaterThanOrEqual(2);
  });

  it('filters by date (a wide range has entries, a past day has none)', async () => {
    const past = await as(admin, request(app).get(`/api/audit-logs?actorId=${operator.user.id}&to=2020-01-01`));
    const recent = await as(
      admin,
      request(app).get(`/api/audit-logs?actorId=${operator.user.id}&from=2020-01-01&to=2099-01-01`),
    );

    expect(past.body.meta.total).toBe(0);
    expect(recent.body.meta.total).toBeGreaterThan(0);
  });

  it.each([
    ['an unknown action', 'action=shipment.delete'],
    ['an unknown entity type', 'entityType=hub'],
    ['a date range the wrong way round', 'from=2026-12-10&to=2026-12-01'],
    ['an unknown parameter', 'sort=asc'],
  ])('rejects %s with 400', async (_label, search) => {
    const res = await as(admin, request(app).get(`/api/audit-logs?${search}`));

    expect(res.status).toBe(400);
  });

  it('is admin only (operator and viewer get 403)', async () => {
    expect((await as(operator, request(app).get('/api/audit-logs'))).status).toBe(403);
    expect((await as(viewer, request(app).get('/api/audit-logs'))).status).toBe(403);
  });
});

describe('audit helpers', () => {
  it('drops secret-looking keys at any depth', () => {
    expect(
      redact({
        name: 'A',
        password: 'x',
        nested: { passwordHash: 'h', token: 't', ok: 1 },
        list: [{ secret: 1, b: 2 }],
      }),
    ).toEqual({ name: 'A', nested: { ok: 1 }, list: [{ b: 2 }] });
  });

  it('keeps only changed fields, plus the ones asked for', () => {
    expect(changedFields({ a: 1, b: 2, v: 1 }, { a: 1, b: 3, v: 2 }, ['v'])).toEqual({
      before: { b: 2, v: 1 },
      after: { b: 3, v: 2 },
    });
  });
});
