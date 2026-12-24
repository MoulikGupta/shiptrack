// Session hardening (ADVANCED_TRACK A-11): refresh-token cookie with rotation and reuse detection,
// server-side sign-out, account lockout, change password and the Origin (CSRF) check.
const request = require('supertest');
const createApp = require('../src/app');
const { query, closePool } = require('../src/db/pool');
const { createTestUser, deleteTestUsers, TEST_PASSWORD } = require('./helpers/auth');

afterAll(async () => {
  await deleteTestUsers();
  await closePool();
});

const COOKIE = 'shiptrack_refresh';
const app = createApp();

/** The refresh cookie from a response, ready to send back ("shiptrack_refresh=<value>"), or null. */
function cookieFrom(res) {
  const header = (res.headers['set-cookie'] ?? []).find((value) => value.startsWith(`${COOKIE}=`));
  return header ? header.split(';')[0] : null;
}

const login = (user, password = TEST_PASSWORD, server = app) =>
  request(server).post('/api/auth/login').send({ email: user.email, password });
const refresh = (cookie) =>
  request(app)
    .post('/api/auth/refresh')
    .set('Cookie', cookie ?? '');
const auditCount = async (action, userId) =>
  (await query('SELECT count(*)::int AS n FROM audit_logs WHERE action = $1 AND entity_id = $2', [action, userId]))
    .rows[0].n;

describe('sign-in and the refresh cookie', () => {
  it('sets an httpOnly, Secure, SameSite=Lax cookie on /api/auth and keeps the token out of the body', async () => {
    const { user } = await createTestUser('viewer');

    const res = await login(user);

    expect(res.status).toBe(200);
    const header = res.headers['set-cookie'].find((value) => value.startsWith(`${COOKIE}=`));
    expect(header).toMatch(/; Path=\/api\/auth/);
    expect(header).toMatch(/; HttpOnly/);
    expect(header).toMatch(/; Secure/);
    expect(header).toMatch(/; SameSite=Lax/);
    expect(header).toMatch(/; Max-Age=604800/);
    expect(Object.keys(res.body.data).sort()).toEqual(['expiresAt', 'token', 'user']);
    // The access token is short-lived now (15 minutes by default).
    const minutesLeft = (Date.parse(res.body.data.expiresAt) - Date.now()) / 60000;
    expect(minutesLeft).toBeGreaterThan(14);
    expect(minutesLeft).toBeLessThanOrEqual(15);
  });

  it('stores only a hash of the refresh token', async () => {
    const { user } = await createTestUser('viewer');
    const value = cookieFrom(await login(user)).split('=')[1];

    const { rows } = await query('SELECT token_hash FROM refresh_tokens WHERE user_id = $1', [user.id]);

    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0].token_hash).not.toContain(value);
  });
});

describe('POST /api/auth/refresh', () => {
  it('swaps the cookie for a new access token and a new cookie (rotation)', async () => {
    const { user } = await createTestUser('operator');
    const first = cookieFrom(await login(user));

    const res = await refresh(first);

    expect(res.status).toBe(200);
    expect(res.body.data.user).toEqual({ id: user.id, name: user.name, email: user.email, role: 'operator' });
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${res.body.data.token}`);
    expect(me.status).toBe(200);
    const second = cookieFrom(res);
    expect(second).not.toBe(first);
    expect((await refresh(second)).status).toBe(200);
  });

  it('treats a reused (already swapped) token as stolen: revokes the whole chain and audits it', async () => {
    const { user } = await createTestUser('operator');
    const stolen = cookieFrom(await login(user));
    const current = cookieFrom(await refresh(stolen)); // the real user moved on

    const reuse = await refresh(stolen);
    const afterwards = await refresh(current);

    expect(reuse.status).toBe(401);
    expect(cookieFrom(reuse)).toBe(`${COOKIE}=`); // told to drop it
    expect(afterwards.status).toBe(401); // the live token of that chain is revoked too
    expect(await auditCount('auth.refresh_reuse', user.id)).toBe(1);
  });

  it('leaves other sign-ins of the same user alone when one chain is revoked', async () => {
    const { user } = await createTestUser('viewer');
    const laptop = cookieFrom(await login(user));
    const phone = cookieFrom(await login(user));
    await refresh(laptop);

    await refresh(laptop); // reuse on the laptop chain

    expect((await refresh(phone)).status).toBe(200);
  });

  it('refuses a missing, malformed, unknown or expired cookie with 401', async () => {
    const { user } = await createTestUser('viewer');
    const expired = cookieFrom(await login(user));
    await query("UPDATE refresh_tokens SET expires_at = now() - interval '1 minute' WHERE user_id = $1", [user.id]);

    const results = await Promise.all([
      refresh(null),
      refresh(`${COOKIE}=not-a-token`),
      refresh(`${COOKIE}=${'A'.repeat(43)}`),
      refresh(expired),
    ]);

    for (const res of results) {
      expect(res.status).toBe(401);
      expect(res.body.error).toMatchObject({ code: 'UNAUTHENTICATED', message: 'Please sign in to continue' });
    }
  });

  it('refuses a deactivated user', async () => {
    const { user } = await createTestUser('viewer');
    const cookie = cookieFrom(await login(user));
    await query('UPDATE users SET is_active = false WHERE id = $1', [user.id]);

    expect((await refresh(cookie)).status).toBe(401);
  });

  it('allows only one of two refreshes sent at the same moment with the same cookie', async () => {
    const { user } = await createTestUser('viewer');
    const cookie = cookieFrom(await login(user));

    const statuses = (await Promise.all([refresh(cookie), refresh(cookie)])).map((res) => res.status).sort();

    expect(statuses).toEqual([200, 401]);
  });
});

describe('POST /api/auth/logout', () => {
  it('revokes the refresh token on the server and clears the cookie', async () => {
    const { user } = await createTestUser('viewer');
    const cookie = cookieFrom(await login(user));

    const res = await request(app).post('/api/auth/logout').set('Cookie', cookie);

    expect(res.status).toBe(204);
    expect(res.headers['set-cookie'][0]).toMatch(new RegExp(`^${COOKIE}=;.*Expires=Thu, 01 Jan 1970`));
    expect((await refresh(cookie)).status).toBe(401);
  });

  it('answers 204 without a cookie, so signing out never fails', async () => {
    expect((await request(app).post('/api/auth/logout')).status).toBe(204);
  });
});

describe('account lockout', () => {
  it('locks the account for 15 minutes after 5 failed sign-ins, even for the right password', async () => {
    const { user } = await createTestUser('operator');
    const server = createApp(); // its own login rate limiter (10 per email)
    const statuses = [];
    for (let i = 0; i < 5; i += 1) {
      statuses.push((await login(user, 'Wrong-pass-1', server)).status);
    }
    const right = await login(user, TEST_PASSWORD, server);

    expect(statuses).toEqual([401, 401, 401, 401, 423]);
    expect(right.status).toBe(423);
    expect(right.body.error).toMatchObject({
      code: 'ACCOUNT_LOCKED',
      message: 'Too many failed sign-ins. Try again in 15 minutes.',
    });
    expect(await auditCount('auth.account_locked', user.id)).toBe(1);
  });

  it('lets the user in again once the lock has passed, and a success resets the count', async () => {
    const { user } = await createTestUser('operator');
    const server = createApp();
    await query("UPDATE users SET failed_logins = 4, locked_until = now() - interval '1 minute' WHERE id = $1", [
      user.id,
    ]);

    const res = await login(user, TEST_PASSWORD, server);
    const { rows } = await query('SELECT failed_logins, locked_until FROM users WHERE id = $1', [user.id]);

    expect(res.status).toBe(200);
    expect(rows[0]).toEqual({ failed_logins: 0, locked_until: null });
  });

  it('does not lock unknown emails or tell them apart from wrong passwords', async () => {
    const server = createApp();
    const statuses = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await request(server)
        .post('/api/auth/login')
        .send({ email: 'nobody-here@test.local', password: 'Wrong-pass-1' });
      statuses.push(res.status);
    }

    expect(new Set(statuses)).toEqual(new Set([401]));
  });
});

describe('POST /api/auth/change-password', () => {
  const change = (session, body, cookie) =>
    request(app)
      .post('/api/auth/change-password')
      .set('Authorization', session.authHeader)
      .set('Cookie', cookie ?? '')
      .send(body);

  it('changes the password, keeps this session and signs out the others', async () => {
    const session = await createTestUser('operator');
    const here = cookieFrom(await login(session.user));
    const elsewhere = cookieFrom(await login(session.user));

    const res = await change(session, { currentPassword: TEST_PASSWORD, newPassword: 'Brand-new-pass-2' }, here);

    expect(res.status).toBe(204);
    expect((await refresh(here)).status).toBe(200);
    expect((await refresh(elsewhere)).status).toBe(401);
    expect((await login(session.user)).status).toBe(401);
    expect((await login(session.user, 'Brand-new-pass-2')).status).toBe(200);
    const { rows } = await query(
      "SELECT after_data FROM audit_logs WHERE action = 'auth.password_change' AND entity_id = $1",
      [session.user.id],
    );
    expect(rows).toEqual([{ after_data: { otherSessionsSignedOut: 1 } }]);
  });

  it('refuses a wrong current password, a reused one and a weak one with 400', async () => {
    const session = await createTestUser('viewer');

    const wrong = await change(session, { currentPassword: 'Not-it-123', newPassword: 'Brand-new-pass-2' });
    const same = await change(session, { currentPassword: TEST_PASSWORD, newPassword: TEST_PASSWORD });
    const weak = await change(session, { currentPassword: TEST_PASSWORD, newPassword: 'short' });

    expect(wrong.body.error.details).toEqual([{ field: 'currentPassword', message: 'Current password is incorrect' }]);
    expect(same.body.error.details).toEqual([
      { field: 'newPassword', message: 'Choose a password different from the current one' },
    ]);
    expect(weak.status).toBe(400);
    expect(weak.body.error.details[0].field).toBe('newPassword');
    expect((await login(session.user)).status).toBe(200); // nothing changed
  });

  it('needs a signed-in user', async () => {
    const res = await request(app)
      .post('/api/auth/change-password')
      .send({ currentPassword: TEST_PASSWORD, newPassword: 'Brand-new-pass-2' });

    expect(res.status).toBe(401);
  });
});

describe('Origin check (CSRF)', () => {
  it('refuses a state-changing request sent from another site', async () => {
    const { user } = await createTestUser('viewer');
    const cookie = cookieFrom(await login(user));

    const fromEvil = await refresh(cookie).set('Origin', 'https://evil.example');
    const sandboxed = await request(app).post('/api/auth/logout').set('Origin', 'null');

    expect(fromEvil.status).toBe(403);
    expect(fromEvil.body.error).toMatchObject({
      code: 'FORBIDDEN',
      message: 'Requests from other sites are not allowed',
    });
    expect(sandboxed.status).toBe(403);
    expect((await refresh(cookie)).status).toBe(200); // the refused request used nothing up
  });

  it('allows our own pages (Origin matches Host), clients without Origin, and reads from anywhere', async () => {
    const { user } = await createTestUser('viewer');

    const sameSite = await request(app)
      .post('/api/auth/login')
      .set('Host', 'shiptrack.example')
      .set('Origin', 'https://shiptrack.example')
      .send({ email: user.email, password: TEST_PASSWORD });
    const read = await request(app).get('/api/health').set('Origin', 'https://evil.example');

    expect(sameSite.status).toBe(200);
    expect(read.status).toBe(200);
  });
});
