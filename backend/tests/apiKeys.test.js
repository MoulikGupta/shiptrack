// Partner API keys (ADVANCED_TRACK A-15), admin side: create (shown once), list, revoke.
const request = require('supertest');
const createApp = require('../src/app');
const { query, closePool } = require('../src/db/pool');
const { hashKey } = require('../src/modules/apiKeys/keyFormat');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
let admin;
let operator;

beforeAll(async () => {
  admin = await createTestUser('admin');
  operator = await createTestUser('operator');
});

afterAll(async () => {
  await deleteTestUsers();
  await closePool();
});

const as = (user, req) => req.set('Authorization', user.authHeader);
const createKey = (body, user = admin) => as(user, request(app).post('/api/api-keys')).send(body);

describe('POST /api/api-keys', () => {
  it('creates a key, shows it once and stores only its hash', async () => {
    const res = await createKey({ name: 'BlueDart integration', scopes: ['shipments:read', 'events:write'] });

    expect(res.status).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const { key, id, prefix } = res.body.data;
    expect(key).toMatch(new RegExp(`^stk_${prefix}_[A-Za-z0-9_-]{43}$`));
    expect(res.body.data).toMatchObject({
      name: 'BlueDart integration',
      scopes: ['shipments:read', 'events:write'],
      createdBy: { id: admin.user.id },
      lastUsedAt: null,
      revokedAt: null,
    });
    const { rows } = await query('SELECT key_hash FROM api_keys WHERE id = $1', [id]);
    expect(rows[0].key_hash).toBe(hashKey(key));
    expect(rows[0].key_hash).not.toContain(key.slice(-43));
  });

  it('logs the creation without the key', async () => {
    const res = await createKey({ name: 'Audit check', scopes: ['shipments:read'] });

    const { rows } = await query(
      "SELECT actor_id, after_data FROM audit_logs WHERE action = 'api_key.create' AND entity_type = 'api_key' AND entity_id = $1",
      [res.body.data.id],
    );
    expect(rows[0].actor_id).toBe(String(admin.user.id));
    expect(rows[0].after_data).toEqual({
      name: 'Audit check',
      prefix: res.body.data.prefix,
      scopes: ['shipments:read'],
    });
    expect(JSON.stringify(rows[0])).not.toContain(res.body.data.key);
  });

  it.each([
    ['no name', { scopes: ['shipments:read'] }],
    ['a one-letter name', { name: 'X', scopes: ['shipments:read'] }],
    ['no scopes', { name: 'Carrier', scopes: [] }],
    ['an unknown scope', { name: 'Carrier', scopes: ['users:write'] }],
    ['a scope twice', { name: 'Carrier', scopes: ['events:write', 'events:write'] }],
    ['an unknown field', { name: 'Carrier', scopes: ['events:write'], prefix: 'aaaaaaaa' }],
  ])('rejects %s (400)', async (_, body) => {
    const res = await createKey(body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('refuses operators (403)', async () => {
    expect((await createKey({ name: 'Carrier', scopes: ['events:write'] }, operator)).status).toBe(403);
  });
});

describe('GET /api/api-keys', () => {
  it('lists keys newest first without the key or its hash', async () => {
    const created = await createKey({ name: 'Listed key', scopes: ['events:write'] });

    const res = await as(admin, request(app).get('/api/api-keys'));

    expect(res.status).toBe(200);
    const listed = res.body.data.find((key) => key.id === created.body.data.id);
    expect(Object.keys(listed).sort()).toEqual([
      'createdAt',
      'createdBy',
      'id',
      'lastUsedAt',
      'name',
      'prefix',
      'revokedAt',
      'scopes',
    ]);
    expect(JSON.stringify(res.body)).not.toContain(created.body.data.key);
  });
});

describe('DELETE /api/api-keys/:id', () => {
  it('revokes a key once and logs it once', async () => {
    const created = await createKey({ name: 'To revoke', scopes: ['events:write'] });
    const revoke = () => as(admin, request(app).delete(`/api/api-keys/${created.body.data.id}`));

    expect((await revoke()).status).toBe(204);
    expect((await revoke()).status).toBe(204);
    const { rows } = await query(
      "SELECT count(*)::int AS n FROM audit_logs WHERE action = 'api_key.revoke' AND entity_id = $1",
      [created.body.data.id],
    );
    expect(rows[0].n).toBe(1);
    const listed = (await as(admin, request(app).get('/api/api-keys'))).body.data.find(
      (key) => key.id === created.body.data.id,
    );
    expect(listed.revokedAt).not.toBeNull();
  });

  it('answers 404 for an unknown key and 400 for a bad id', async () => {
    expect((await as(admin, request(app).delete('/api/api-keys/999999999'))).status).toBe(404);
    expect((await as(admin, request(app).delete('/api/api-keys/abc'))).status).toBe(400);
  });
});
