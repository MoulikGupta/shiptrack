// Swagger UI (ADVANCED_TRACK A-01): served from docs/openapi.yaml outside production only.
const fs = require('node:fs');
const request = require('supertest');
const createApp = require('../src/app');
const { apiDocsAvailable, SPEC_PATH } = require('../src/modules/apiDocs/routes');

const app = createApp();

describe('API docs (A-01)', () => {
  it('serves Swagger UI without inline scripts, so the strict CSP stays on', async () => {
    const res = await request(app).get('/api/docs/');

    expect(res.status).toBe(200);
    expect(res.text).toContain('swagger-ui-bundle.js');
    expect(res.text).not.toMatch(/<script(?![^>]*src=)[^>]*>/);
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
  });

  it('points Swagger UI at the contract file, served unchanged', async () => {
    const init = await request(app).get('/api/docs/swagger-ui-init.js');
    const spec = await request(app).get('/api/docs/openapi.yaml');

    expect(init.text).toMatch(/"customOptions": \{[^}]*"url": "\/api\/docs\/openapi.yaml"/);
    expect(spec.status).toBe(200);
    expect(spec.headers['content-type']).toMatch(/^application\/yaml/);
    expect(spec.text).toBe(fs.readFileSync(SPEC_PATH, 'utf8'));
  });

  it('redirects /api/docs to /api/docs/ so the relative asset links work', async () => {
    const res = await request(app).get('/api/docs');

    expect(res.status).toBe(301);
    expect(res.headers.location).toBe('/api/docs/');
  });

  it('is never available in production', () => {
    expect(apiDocsAvailable('production')).toBe(false);
    expect(apiDocsAvailable('development')).toBe(true);
    expect(apiDocsAvailable('test')).toBe(true);
  });
});
