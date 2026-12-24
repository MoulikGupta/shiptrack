import { request } from './client';

/**
 * GET /api/audit-logs (admin, A-02): newest first.
 * @param {{ entityType?, entityId?, actorId?, action?, from?, to?, page?, pageSize? }} params
 * @returns {Promise<{ data: object[], meta: { page, pageSize, total, totalPages } }>}
 */
export function listAuditLogs(params) {
  return request('GET', '/audit-logs', { query: params });
}
