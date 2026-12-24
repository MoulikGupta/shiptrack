// Security hardening (IMPLEMENTATION.md E-08, §10): login rate limit, helmet headers, body limit.
const request = require('supertest');
const createApp = require('../src/app');
const { query, closePool } = require('../src/db/pool');
const { createTestUser, deleteTestUsers, TEST_PASSWORD } = require('./helpers/auth');
const { LOGIN_MAX_ATTEMPTS } = require('../src/middleware/rateLimit');

let operator;

beforeAll(async () => {
  operator = await createTestUser('operator');
});

afterAll(async () => {
  await deleteTestUsers();
  await closePool();
});

const login = (app, body) => request(app).post('/api/auth/login').send(body);
// The account lockout (A-11, tested in sessions.test.js) would stop these tests at 5 failures;
// clearing it keeps this file about the per-email rate limit only.
const clearLockout = (user) =>
  query('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1', [user.id]);

describe('login rate limit', () => {
  it(`blocks the ${LOGIN_MAX_ATTEMPTS + 1}th attempt for one email with 429, even with the right password`, async () => {
    const app = createApp();
    for (let i = 0; i < LOGIN_MAX_ATTEMPTS; i += 1) {
      const res = await login(app, { email: operator.user.email, password: 'wrong-password-1' });
      expect(res.status).toBe(401);
      await clearLockout(operator.user);
    }

    const blocked = await login(app, { email: operator.user.email, password: TEST_PASSWORD });

    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatchObject({
      code: 'RATE_LIMITED',
      message: 'Too many sign-in attempts. Try again in 15 minutes.',
    });
    expect(blocked.body.error.requestId).toEqual(expect.any(String));
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('counts the email case-insensitively and invalid bodies too', async () => {
    const app = createApp();
    for (let i = 0; i < LOGIN_MAX_ATTEMPTS; i += 1) {
      const email = i % 2 === 0 ? operator.user.email.toUpperCase() : ` ${operator.user.email} `;
      await login(app, { email, password: '' }); // 400, still counted
    }

    expect((await login(app, { email: operator.user.email, password: TEST_PASSWORD })).status).toBe(429);
  });

  it('does not count successful sign-ins', async () => {
    const app = createApp();
    for (let i = 0; i <= LOGIN_MAX_ATTEMPTS; i += 1) {
      expect((await login(app, { email: operator.user.email, password: TEST_PASSWORD })).status).toBe(200);
    }

    expect((await login(app, { email: operator.user.email, password: TEST_PASSWORD })).status).toBe(200);
  });

  it('keeps other accounts working while one is blocked', async () => {
    const app = createApp();
    for (let i = 0; i <= LOGIN_MAX_ATTEMPTS; i += 1) {
      await login(app, { email: 'someone-else@test.local', password: 'guess1234' });
    }

    expect((await login(app, { email: operator.user.email, password: TEST_PASSWORD })).status).toBe(200);
  });

  it('does not limit other routes', async () => {
    const app = createApp();
    for (let i = 0; i <= LOGIN_MAX_ATTEMPTS; i += 1) {
      await request(app).get('/api/health');
    }

    expect((await request(app).get('/api/health')).status).toBe(200);
  });
});

describe('security headers and body limit', () => {
  it('sends helmet headers and no X-Powered-By', async () => {
    const res = await request(createApp()).get('/api/health');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('rejects a JSON body over 100 kb with 413, not 500', async () => {
    const res = await request(createApp())
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(110 * 1024) }));

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});
