// Every API route against the permission matrix (IMPLEMENTATION.md §3, F-10; tasks T3.3, T3.4, T3.16).
// For each route: no token → 401 (unless public); each role → allowed (any status but 401/403) or 403.
// Requests use empty bodies and unknown ids, so allowed calls stop at validation (400) or 404:
// nothing in the database changes.
const request = require('supertest');
const createApp = require('../src/app');
const { closePool } = require('../src/db/pool');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const ALL = ['admin', 'operator', 'viewer'];
const WRITERS = ['admin', 'operator'];
const ADMIN_ONLY = ['admin'];
const PUBLIC = 'public';
const UNKNOWN_ID = '999999999';

// The matrix, one line per route. A new route must be added here or the coverage test fails.
const MATRIX = [
  ['GET', '/api/health', PUBLIC],
  ['POST', '/api/auth/login', PUBLIC],
  ['GET', '/api/auth/me', ALL],
  ['GET', '/api/dashboard/summary', ALL],
  ['GET', '/api/dashboard/map', ALL],
  ['GET', '/api/hubs', ALL],
  ['GET', '/api/shipments', ALL],
  ['GET', '/api/shipments/:id', ALL],
  ['POST', '/api/shipments', WRITERS],
  ['PUT', '/api/shipments/:id', WRITERS],
  ['POST', '/api/shipments/:id/events', WRITERS],
  ['GET', '/api/users', ADMIN_ONLY],
  ['POST', '/api/users', ADMIN_ONLY],
  ['PATCH', '/api/users/:id', ADMIN_ONLY],
];

// Reads the routes Express actually registered (Express 4 internals: app._router.stack).
function registeredRoutes() {
  const routes = new Set();
  const add = (prefix, route) => {
    for (const method of Object.keys(route.methods)) {
      const path = `${prefix}${route.path === '/' ? '' : route.path}`;
      routes.add(`${method.toUpperCase()} ${path}`);
    }
  };
  for (const layer of app._router.stack) {
    if (layer.route) {
      add('', layer.route);
    } else if (layer.name === 'router') {
      // A mounted router's prefix is only kept as a regexp, e.g. ^\/api\/shipments\/?(?=\/|$)
      const prefix = layer.regexp.source.replace('^', '').replace('\\/?(?=\\/|$)', '').replaceAll('\\/', '/');
      for (const inner of layer.handle.stack) {
        if (inner.route) add(prefix, inner.route);
      }
    }
  }
  return [...routes].sort();
}

const tokens = {};

beforeAll(async () => {
  for (const role of ALL) {
    tokens[role] = (await createTestUser(role)).authHeader;
  }
});

afterAll(async () => {
  await deleteTestUsers();
  await closePool();
});

function send(method, path, authHeader) {
  let req = request(app)[method.toLowerCase()](path.replace(':id', UNKNOWN_ID));
  if (authHeader) req = req.set('Authorization', authHeader);
  return method === 'GET' ? req : req.send({});
}

describe('permission matrix', () => {
  it('lists every registered route (add new routes to MATRIX)', () => {
    const inMatrix = MATRIX.map(([method, path]) => `${method} ${path}`).sort();

    expect(registeredRoutes()).toEqual(inMatrix);
  });

  const protectedRoutes = MATRIX.filter(([, , roles]) => roles !== PUBLIC);

  it.each(protectedRoutes)('%s %s without a token → 401', async (method, path) => {
    const res = await send(method, path);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  const cases = protectedRoutes.flatMap(([method, path, roles]) =>
    ALL.map((role) => [method, path, role, roles.includes(role)]),
  );

  it.each(cases)('%s %s as %s → allowed: %s', async (method, path, role, allowed) => {
    const res = await send(method, path, tokens[role]);

    if (allowed) {
      expect([401, 403]).not.toContain(res.status);
    } else {
      // 403 even though the body is invalid: permission is checked before validation.
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    // No endpoint ever returns a password hash (F-01 acceptance).
    expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$|password_?hash/i);
  });
});
