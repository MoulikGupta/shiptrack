import { request } from './client';

/** GET /api/users (admin) → { data: User[] } */
export function listUsers() {
  return request('GET', '/users');
}

/** POST /api/users (admin) @param {{ name, email, password, role }} input */
export function createUser(input) {
  return request('POST', '/users', { body: input });
}

/** PATCH /api/users/:id (admin) @param {{ name?, role?, isActive? }} changes */
export function updateUser(id, changes) {
  return request('PATCH', `/users/${encodeURIComponent(id)}`, { body: changes });
}
