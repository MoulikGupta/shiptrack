const request = require('supertest');
const createApp = require('../src/app');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const { createTestUser, deleteTestUsers } = require('./helpers/auth');

const app = createApp();
const INACTIVE_HUB = 'Test inactive hub';

beforeAll(async () => {
  await seedHubs(pool);
  await query('INSERT INTO hubs (name, lat, lng, is_active) VALUES ($1, 0, 0, false) ON CONFLICT DO NOTHING', [
    INACTIVE_HUB,
  ]);
});

afterAll(async () => {
  await query('DELETE FROM hubs WHERE name = $1', [INACTIVE_HUB]);
  await deleteTestUsers();
  await closePool();
});

describe('GET /api/hubs', () => {
  it('returns active hubs with numeric coordinates, sorted by name', async () => {
    const { authHeader } = await createTestUser('viewer');

    const res = await request(app).get('/api/hubs').set('Authorization', authHeader);

    expect(res.status).toBe(200);
    const bengaluru = res.body.data.find((hub) => hub.name === 'Bengaluru');
    expect(bengaluru).toEqual({ id: expect.any(Number), name: 'Bengaluru', state: null, lat: 12.97, lng: 77.59 });
    const names = res.body.data.map((hub) => hub.name);
    expect(names).toEqual([...names].sort());
  });

  it('leaves out inactive hubs', async () => {
    const { authHeader } = await createTestUser('operator');

    const res = await request(app).get('/api/hubs').set('Authorization', authHeader);

    expect(res.body.data.map((hub) => hub.name)).not.toContain(INACTIVE_HUB);
  });

  it('rejects a request without a token with 401', async () => {
    const res = await request(app).get('/api/hubs');

    expect(res.status).toBe(401);
  });
});
