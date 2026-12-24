// /api/users (F-02) against the test database.
const request = require('supertest');
const createApp = require('../src/app');
const { query, closePool } = require('../src/db/pool');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
// Users created through the API in this file use this domain, so afterAll can remove them.
const DOMAIN = '@users-api.test.local';
const VALID = { name: 'Nina Operator', email: `Nina${DOMAIN}`, password: 'secret123', role: 'operator' };
let admin;
let operator;
let viewer;

beforeAll(async () => {
  admin = await createTestUser('admin');
  operator = await createTestUser('operator');
  viewer = await createTestUser('viewer');
});

afterEach(async () => {
  await query('DELETE FROM users WHERE email LIKE $1', [`%${DOMAIN}`]);
});

afterAll(async () => {
  await deleteTestUsers();
  await closePool();
});

const asAdmin = (req) => req.set('Authorization', admin.authHeader);

describe('GET /api/users', () => {
  it('lists users without password hashes, admins first', async () => {
    const res = await asAdmin(request(app).get('/api/users'));

    expect(res.status).toBe(200);
    const me = res.body.data.find((u) => u.id === admin.user.id);
    expect(me).toEqual({
      id: admin.user.id,
      name: admin.user.name,
      email: admin.user.email,
      role: 'admin',
      isActive: true,
      lastLoginAt: null,
      createdAt: expect.any(String),
    });
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);
    const roles = res.body.data.map((u) => u.role);
    expect(roles.indexOf('viewer')).toBeGreaterThan(roles.lastIndexOf('admin'));
  });

  it.each([['operator'], ['viewer']])('is forbidden for %s (403)', async (role) => {
    const who = role === 'operator' ? operator : viewer;
    const res = await request(app).get('/api/users').set('Authorization', who.authHeader);

    expect(res.status).toBe(403);
  });

  it('needs a token (401)', async () => {
    expect((await request(app).get('/api/users')).status).toBe(401);
  });
});

describe('POST /api/users', () => {
  it('creates a user who can then sign in (email stored lower-case)', async () => {
    const res = await asAdmin(request(app).post('/api/users')).send(VALID);

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: 'Nina Operator',
      email: `nina${DOMAIN}`,
      role: 'operator',
      isActive: true,
    });
    const login = await request(app).post('/api/auth/login').send({ email: VALID.email, password: VALID.password });
    expect(login.status).toBe(200);
    expect(login.body.data.user.role).toBe('operator');
  });

  it('rejects an email that differs only by case (409 on email)', async () => {
    await asAdmin(request(app).post('/api/users')).send(VALID);
    const res = await asAdmin(request(app).post('/api/users')).send({ ...VALID, email: `NINA${DOMAIN}` });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(res.body.error.details).toEqual([{ field: 'email', message: 'A user with this email already exists' }]);
  });

  it('creates only one user when the same request is sent twice at once', async () => {
    const [a, b] = await Promise.all([
      asAdmin(request(app).post('/api/users')).send(VALID),
      asAdmin(request(app).post('/api/users')).send(VALID),
    ]);

    expect([a.status, b.status].sort()).toEqual([201, 409]);
  });

  it.each([
    ['short name', { name: 'N' }, 'name'],
    ['bad email', { email: 'not-an-email' }, 'email'],
    ['short password', { password: 'abc1' }, 'password'],
    ['password over 72 characters', { password: `a1${'x'.repeat(71)}` }, 'password'],
    ['password without a digit', { password: 'onlyletters' }, 'password'],
    ['password without a letter', { password: '12345678' }, 'password'],
    ['unknown role', { role: 'boss' }, 'role'],
    ['unknown key', { isActive: false }, 'body'],
  ])('rejects %s (400)', async (_label, change, field) => {
    const res = await asAdmin(request(app).post('/api/users')).send({ ...VALID, ...change });

    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });

  it('is forbidden for an operator (403)', async () => {
    const res = await request(app).post('/api/users').set('Authorization', operator.authHeader).send(VALID);

    expect(res.status).toBe(403);
  });
});

describe('PATCH /api/users/:id', () => {
  async function createViaApi(overrides = {}) {
    const res = await asAdmin(request(app).post('/api/users')).send({ ...VALID, ...overrides });
    return res.body.data;
  }

  it('changes name and role', async () => {
    const user = await createViaApi();
    const res = await asAdmin(request(app).patch(`/api/users/${user.id}`)).send({ name: 'Nina V', role: 'viewer' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: user.id, name: 'Nina V', role: 'viewer' });
  });

  it('deactivates a user, who can then no longer sign in, and reactivates them', async () => {
    const user = await createViaApi();

    const off = await asAdmin(request(app).patch(`/api/users/${user.id}`)).send({ isActive: false });
    expect(off.body.data.isActive).toBe(false);
    const login = await request(app).post('/api/auth/login').send({ email: VALID.email, password: VALID.password });
    expect(login.status).toBe(401);

    const on = await asAdmin(request(app).patch(`/api/users/${user.id}`)).send({ isActive: true });
    expect(on.body.data.isActive).toBe(true);
  });

  it.each([
    [{ role: 'viewer' }, 'role'],
    [{ isActive: false }, 'isActive'],
  ])('rejects changing your own %o (409)', async (change, field) => {
    const res = await asAdmin(request(app).patch(`/api/users/${admin.user.id}`)).send(change);

    expect(res.status).toBe(409);
    expect(res.body.error.details[0].field).toBe(field);
  });

  it('lets an admin rename themselves', async () => {
    const res = await asAdmin(request(app).patch(`/api/users/${admin.user.id}`)).send({ name: admin.user.name });

    expect(res.status).toBe(200);
  });

  it('never leaves zero admins when two admins demote each other at the same time', async () => {
    const other = await createViaApi({ role: 'admin', email: `second${DOMAIN}` });
    const otherLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: `second${DOMAIN}`, password: VALID.password });
    const otherHeader = `Bearer ${otherLogin.body.data.token}`;

    const [a, b] = await Promise.all([
      asAdmin(request(app).patch(`/api/users/${other.id}`)).send({ role: 'operator' }),
      request(app).patch(`/api/users/${admin.user.id}`).set('Authorization', otherHeader).send({ role: 'operator' }),
    ]);

    // One wins; the loser was no longer an admin by the time its turn came.
    expect([a.status, b.status].sort()).toEqual([200, 403]);
    const { rows } = await query(
      "SELECT count(*)::int AS n FROM users WHERE id = ANY($1::bigint[]) AND role = 'admin' AND is_active",
      [[admin.user.id, other.id]],
    );
    expect(rows[0].n).toBe(1);
    // Put the test admin back if it lost (other tests in this file use it).
    await query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  });

  it('rejects a non-numeric user id (400)', async () => {
    const res = await asAdmin(request(app).patch('/api/users/abc')).send({ name: 'Nobody' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 404 for an unknown user', async () => {
    const res = await asAdmin(request(app).patch('/api/users/99999999')).send({ name: 'Nobody' });

    expect(res.status).toBe(404);
  });

  it.each([
    ['an empty body', {}],
    ['an unknown key', { email: `x${DOMAIN}` }],
    ['a non-boolean isActive', { isActive: 'no' }],
  ])('rejects %s (400)', async (_label, body) => {
    const user = await createViaApi();
    const res = await asAdmin(request(app).patch(`/api/users/${user.id}`)).send(body);

    expect(res.status).toBe(400);
  });

  it('is forbidden for an operator (403)', async () => {
    const res = await request(app)
      .patch(`/api/users/${viewer.user.id}`)
      .set('Authorization', operator.authHeader)
      .send({ role: 'admin' });

    expect(res.status).toBe(403);
  });
});
