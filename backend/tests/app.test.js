const request = require('supertest');
const createApp = require('../src/app');

const app = createApp();

describe('GET /api/health', () => {
  it('returns ok with uptime', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(typeof res.body.uptimeSeconds).toBe('number');
  });

  it('returns a request id header', async () => {
    const res = await request(app).get('/api/health');

    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('reuses the request id sent by the caller', async () => {
    const res = await request(app).get('/api/health').set('X-Request-Id', 'abc-123');

    expect(res.headers['x-request-id']).toBe('abc-123');
  });
});

describe('unknown routes', () => {
  it('returns 404 in the standard error format', async () => {
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });
});

describe('invalid JSON body', () => {
  it('returns 400 VALIDATION_ERROR instead of 500', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{not json');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
