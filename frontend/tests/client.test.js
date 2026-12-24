import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, request } from '../src/api/client';

function mockFetch(status, body) {
  globalThis.fetch = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body });
}

describe('api client', () => {
  afterEach(() => vi.restoreAllMocks());

  it('builds the URL with /api and skips empty query values', async () => {
    mockFetch(200, { data: [] });

    await request('GET', '/shipments', { query: { page: 2, q: '', status: undefined } });

    expect(fetch.mock.calls[0][0]).toBe('/api/shipments?page=2');
  });

  it('returns a file and its server-given name in download mode', async () => {
    const blob = new Blob(['a,b\r\n']);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => blob,
      headers: new Headers({ 'Content-Disposition': 'attachment; filename="shipments-2026-12-21.csv"' }),
    });

    const result = await request('GET', '/shipments/export.csv', { download: true });

    expect(result).toEqual({ blob, fileName: 'shipments-2026-12-21.csv' });
  });

  it('sends a FormData body as it is, leaving the multipart Content-Type to the browser', async () => {
    mockFetch(201, { data: { id: 1 } });
    const form = new FormData();
    form.append('file', new Blob(['%PDF']), 'a.pdf');

    await request('POST', '/shipments/1/documents', { body: form });

    const [, options] = fetch.mock.calls[0];
    expect(options.body).toBe(form);
    expect(options.headers['Content-Type']).toBeUndefined();
  });

  it('adds extra headers and leaves out the ones without a value', async () => {
    mockFetch(201, { data: {} });

    await request('POST', '/shipments', { body: {}, headers: { 'Idempotency-Key': 'k-1', 'X-Empty': undefined } });

    const [, options] = fetch.mock.calls[0];
    expect(options.headers['Idempotency-Key']).toBe('k-1');
    expect('X-Empty' in options.headers).toBe(false);
  });

  it('sends a plain object as JSON', async () => {
    mockFetch(200, { data: {} });

    await request('PUT', '/shipments/1', { body: { consignee: 'A' } });

    const [, options] = fetch.mock.calls[0];
    expect(options.body).toBe('{"consignee":"A"}');
    expect(options.headers['Content-Type']).toBe('application/json');
  });

  it('turns an API error response into an ApiError', async () => {
    mockFetch(400, { error: { code: 'VALIDATION_ERROR', message: 'Bad', details: [{ field: 'q', message: 'Bad' }] } });

    const error = await request('GET', '/shipments').catch((e) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', message: 'Bad' });
    expect(error.details).toHaveLength(1);
  });

  it('keeps the latest record that a 409 STALE_VERSION sends back', async () => {
    mockFetch(409, { error: { code: 'STALE_VERSION', message: 'Changed', current: { id: 7, version: 3 } } });

    const error = await request('PUT', '/shipments/7', { body: { version: 2 } }).catch((e) => e);

    expect(error).toMatchObject({ status: 409, code: 'STALE_VERSION', current: { id: 7, version: 3 } });
  });

  it('reports a network failure in plain language', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    const error = await request('GET', '/shipments').catch((e) => e);

    expect(error.code).toBe('NETWORK_ERROR');
  });
});
