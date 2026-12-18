// Role names, matching the API (IMPLEMENTATION.md §3).
export const ROLES = Object.freeze({ ADMIN: 'admin', OPERATOR: 'operator', VIEWER: 'viewer' });

/**
 * Admins and operators may create shipments and add events. This only hides buttons;
 * the server enforces the same rule (403) on every request.
 */
export function canManageShipments(user) {
  return user?.role === ROLES.ADMIN || user?.role === ROLES.OPERATOR;
}

/** Only admins manage users (F-02). */
export function isAdmin(user) {
  return user?.role === ROLES.ADMIN;
}

export const ROLE_LABELS = Object.freeze({ admin: 'Admin', operator: 'Operator', viewer: 'Viewer' });
