import { request } from './client';

/**
 * POST /api/auth/login (ARCHITECTURE.md §6.3).
 * @returns {Promise<{ data: { token, expiresAt, user: { id, name, email, role } } }>}
 */
export function login({ email, password }) {
  return request('POST', '/auth/login', { body: { email, password } });
}

/**
 * POST /api/auth/refresh (A-11): the browser sends the httpOnly refresh cookie by itself.
 * @returns {Promise<{ data: { token, expiresAt, user } }>} and a new cookie
 */
export function refresh() {
  return request('POST', '/auth/refresh');
}

/** POST /api/auth/logout (A-11): ends the session on the server and clears the cookie. */
export function logout() {
  return request('POST', '/auth/logout');
}

/** POST /api/auth/change-password (A-11): signs out the user's other sessions. */
export function changePassword({ currentPassword, newPassword }) {
  return request('POST', '/auth/change-password', { body: { currentPassword, newPassword } });
}
