import { request } from './client';

// Shipment documents (IMPLEMENTATION.md E-04).

/** GET /api/shipments/:id/documents, newest first. */
export function listDocuments(shipmentId) {
  return request('GET', `/shipments/${encodeURIComponent(shipmentId)}/documents`);
}

/**
 * POST /api/shipments/:id/documents (operators and admins), multipart field `file`.
 * @param {File} file
 * @param {'general'|'pod'} [kind] 'pod' = proof of delivery (A-12), only for a delivered shipment
 */
export function uploadDocument(shipmentId, file, kind = 'general') {
  const form = new FormData();
  form.append('file', file);
  return request('POST', `/shipments/${encodeURIComponent(shipmentId)}/documents`, { body: form, query: { kind } });
}

/**
 * GET /api/documents/:id/download-url: a signed link that works for 5 minutes, without the token.
 * @returns {Promise<{ data: { url: string, expiresAt: string } }>}
 */
export function getDownloadUrl(documentId) {
  return request('GET', `/documents/${encodeURIComponent(documentId)}/download-url`);
}

/** DELETE /api/documents/:id (operators and admins). */
export function deleteDocument(documentId) {
  return request('DELETE', `/documents/${encodeURIComponent(documentId)}`);
}
