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

  it('turns an API error response into an ApiError', async () => {
    mockFetch(400, { error: { code: 'VALIDATION_ERROR', message: 'Bad', details: [{ field: 'q', message: 'Bad' }] } });

    const error = await request('GET', '/shipments').catch((e) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', message: 'Bad' });
    expect(error.details).toHaveLength(1);
  });

  it('reports a network failure in plain language', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    const error = await request('GET', '/shipments').catch((e) => e);

    expect(error.code).toBe('NETWORK_ERROR');
  });
});
