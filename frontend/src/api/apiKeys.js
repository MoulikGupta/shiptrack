import { request } from './client';

// Partner API keys (A-15), admin only.

/** GET /api/api-keys → { data: ApiKey[] } (never the key itself) */
export function listApiKeys() {
  return request('GET', '/api-keys');
}

/** POST /api/api-keys @param {{ name: string, scopes: string[] }} input → { data: ApiKey & { key } } */
export function createApiKey(input) {
  return request('POST', '/api-keys', { body: input });
}

/** DELETE /api/api-keys/:id → revoked at once (204) */
export function revokeApiKey(id) {
  return request('DELETE', `/api-keys/${encodeURIComponent(id)}`);
}
