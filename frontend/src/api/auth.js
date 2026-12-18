import { request } from './client';

/**
 * POST /api/auth/login (ARCHITECTURE.md §6.3).
 * @returns {Promise<{ data: { token, expiresAt, user: { id, name, email, role } } }>}
 */
export function login({ email, password }) {
  return request('POST', '/auth/login', { body: { email, password } });
}

/**
 * GET /api/auth/me — the signed-in user, with the role as the server sees it now.
 * @returns {Promise<{ data: { id, name, email, role } }>}
 */
export function getCurrentUser() {
  return request('GET', '/auth/me');
}
