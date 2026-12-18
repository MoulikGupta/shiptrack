import { request } from './client';

/** GET /api/hubs → { data: [{ id, name, state, lat, lng }] } (active hubs, sorted by name) */
export function listHubs() {
  return request('GET', '/hubs');
}
