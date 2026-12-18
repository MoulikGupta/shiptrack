const bcrypt = require('bcryptjs');
const request = require('supertest');
const createApp = require('../src/app');
const { query, closePool } = require('../src/db/pool');
const { createTestUser, signToken, deleteTestUsers, TEST_PASSWORD } = require('./helpers/auth');

const app = createApp();

afterAll(async () => {
  await deleteTestUsers();
  await closePool();
});

function login(body) {
  return request(app).post('/api/auth/login').send(body);
}

describe('POST /api/auth/login', () => {
  it('returns a token, expiry and the user without the password hash', async () => {
    const { user } = await createTestUser('operator');

    const res = await login({ email: user.email, password: TEST_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.data.user).toEqual({ id: user.id, name: user.name, email: user.email, role: 'operator' });
    expect(typeof res.body.data.token).toBe('string');
    expect(Date.parse(res.body.data.expiresAt)).toBeGreaterThan(Date.now());
    expect(JSON.stringify(res.body)).not.toMatch(/password|\$2[aby]\$/i);
  });

  it('accepts the email in any case and with surrounding spaces', async () => {
    const { user } = await createTestUser('viewer');

    const res = await login({ email: `  ${user.email.toUpperCase()} `, password: TEST_PASSWORD });

    expect(res.status).toBe(200);
  });

  it('stores a bcrypt hash and updates last_login_at', async () => {
    const { user } = await createTestUser('viewer');

    await login({ email: user.email, password: TEST_PASSWORD });

    const { rows } = await query('SELECT password_hash, last_login_at FROM users WHERE id = $1', [user.id]);
    expect(rows[0].password_hash).toMatch(/^\$2/);
    expect(rows[0].last_login_at).not.toBeNull();
  });

  it('gives the same 401 for a wrong password and an unknown email', async () => {
    const { user } = await createTestUser('viewer');

    const wrongPassword = await login({ email: user.email, password: 'wrong-password-1' });
    const unknownEmail = await login({ email: 'nobody@test.local', password: 'wrong-password-1' });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error.message).toBe('Invalid email or password');
    expect(unknownEmail.body.error.message).toBe(wrongPassword.body.error.message);
    expect(unknownEmail.body.error.code).toBe(wrongPassword.body.error.code);
  });

  it('still runs one bcrypt compare when the email is unknown (no timing hint)', async () => {
    const compare = jest.spyOn(bcrypt, 'compare');
    try {
      const res = await login({ email: 'nobody-here@test.local', password: 'Whatever123' });

      expect(res.status).toBe(401);
      expect(compare).toHaveBeenCalledTimes(1);
      expect(compare.mock.calls[0][1]).toMatch(/^\$2[aby]\$/); // compared against a real (dummy) hash
    } finally {
      compare.mockRestore();
    }
  });

  it('rejects a deactivated user with the same generic 401', async () => {
    const { user } = await createTestUser('operator', { isActive: false });

    const res = await login({ email: user.email, password: TEST_PASSWORD });

    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid email or password');
  });

  it('rejects a missing password with 400 and a field detail', async () => {
    const res = await login({ email: 'a@test.local' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toContainEqual({ field: 'password', message: 'Password is required' });
  });

  it('rejects an invalid email format with 400', async () => {
    const res = await login({ email: 'not-an-email', password: 'x' });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('email');
  });

  it('rejects unknown keys in the body with 400', async () => {
    const res = await login({ email: 'a@test.local', password: 'x', role: 'admin' });

    expect(res.status).toBe(400);
  });
});

describe('GET /api/auth/me', () => {
  it('returns the signed-in user', async () => {
    const { user, authHeader } = await createTestUser('admin');

    const res = await request(app).get('/api/auth/me').set('Authorization', authHeader);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ id: user.id, name: user.name, email: user.email, role: 'admin' });
  });

  it('works with a token issued by the login endpoint', async () => {
    const { user } = await createTestUser('viewer');
    const { body } = await login({ email: user.email, password: TEST_PASSWORD });

    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${body.data.token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(user.id);
  });

  it('rejects a request without a token with 401', async () => {
    const res = await request(app).get('/api/auth/me');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects a token signed with another secret with 401', async () => {
    const { user } = await createTestUser('viewer');
    const forged = signToken(user, { secret: 'some-other-secret-that-is-long-enough-123' });

    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${forged}`);

    expect(res.status).toBe(401);
  });

  it('rejects an unsigned token (alg "none") with 401', async () => {
    const { user } = await createTestUser('admin');
    const encode = (part) => Buffer.from(JSON.stringify(part)).toString('base64url');
    const unsigned = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: String(user.id), role: 'admin' })}.`;

    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${unsigned}`);

    expect(res.status).toBe(401);
  });

  it('rejects an expired token with 401', async () => {
    const { user } = await createTestUser('viewer');
    const expired = signToken(user, { expiresIn: -10 });

    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expired}`);

    expect(res.status).toBe(401);
  });

  it('rejects a valid token once the user is deactivated', async () => {
    const { user, authHeader } = await createTestUser('operator');
    await query('UPDATE users SET is_active = false WHERE id = $1', [user.id]);

    const res = await request(app).get('/api/auth/me').set('Authorization', authHeader);

    expect(res.status).toBe(401);
  });

  it('uses the role from the database, not the one in the token', async () => {
    const { user, authHeader } = await createTestUser('admin');
    await query("UPDATE users SET role = 'viewer' WHERE id = $1", [user.id]);

    const res = await request(app).get('/api/auth/me').set('Authorization', authHeader);

    expect(res.body.data.role).toBe('viewer');
  });
});
