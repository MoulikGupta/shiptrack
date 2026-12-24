import { request } from './client';

/** @param {{ page?, pageSize?, q?, status?, from?, to?, atRisk?: 'true', sortBy?, sortDir? }} params */
export function listShipments(params) {
  return request('GET', '/shipments', { query: params });
}

/**
 * GET /api/shipments/export.csv (E-05, admin only): every shipment matching the filters, no paging.
 * @param {{ q?, status?, from?, to?, sortBy?, sortDir? }} params
 * @returns {Promise<{ blob: Blob, fileName: string }>}
 */
export function exportShipmentsCsv(params) {
  return request('GET', '/shipments/export.csv', { query: params, download: true });
}

export function getShipment(id) {
  return request('GET', `/shipments/${encodeURIComponent(id)}`);
}

/**
 * POST /api/shipments (F-04).
 * @param {{ origin, destination, consignee, weightKg, expectedDeliveryDate? }} input
 * @param {string} [idempotencyKey] same key on a retry = no second shipment (A-04)
 */
export function createShipment(input, idempotencyKey) {
  return request('POST', '/shipments', { body: input, headers: { 'Idempotency-Key': idempotencyKey } });
}

/**
 * POST /api/shipments/import?dryRun=true (A-06): checks a CSV file, saves nothing.
 * @param {File} file
 * @returns {Promise<{ data: { total, valid, errors: {row, field, message}[], rows: {row, values}[] } }>}
 */
export function checkImport(file) {
  const form = new FormData();
  form.append('file', file);
  return request('POST', '/shipments/import', { query: { dryRun: 'true' }, body: form });
}

/**
 * POST /api/shipments/import?dryRun=false (A-06): creates every shipment in the file, or none (422).
 * @param {string} [idempotencyKey] same key and file on a retry = imported once (A-04)
 * @returns {Promise<{ data: { created: number, shipments: {id, shipmentNo}[] } }>}
 */
export function importShipments(file, idempotencyKey) {
  const form = new FormData();
  form.append('file', file);
  return request('POST', '/shipments/import', {
    query: { dryRun: 'false' },
    body: form,
    headers: { 'Idempotency-Key': idempotencyKey },
  });
}

/**
 * POST /api/shipments/:id/events (F-07).
 * @param {{ status, location, remarks?, eventTime? }} input
 * @param {string} [idempotencyKey] same key on a retry = no second event (A-04)
 * @returns {Promise<{ data: { event, shipment } }>}
 */
export function addEvent(id, input, idempotencyKey) {
  return request('POST', `/shipments/${encodeURIComponent(id)}/events`, {
    body: input,
    headers: { 'Idempotency-Key': idempotencyKey },
  });
}

/**
 * PUT /api/shipments/:id (F-06) — only the fields that changed; null clears the delivery date.
 * @returns {Promise<{ data: object }>} the updated shipment (without events)
 */
export function updateShipment(id, changes) {
  return request('PUT', `/shipments/${encodeURIComponent(id)}`, { body: changes });
}

/**
 * PUT /api/shipments/:id/route (A-16, admin/operator) — the whole planned route.
 * @param {{ hub: string, plannedArrival: string }[]} stops origin first, destination last
 * @returns {Promise<{ data: object }>} the shipment detail with its new `route`
 */
export function saveRoutePlan(id, stops) {
  return request('PUT', `/shipments/${encodeURIComponent(id)}/route`, { body: { stops } });
}

/** DELETE /api/shipments/:id/route (A-16, admin/operator); 204, also when there was no plan. */
export function clearRoutePlan(id) {
  return request('DELETE', `/shipments/${encodeURIComponent(id)}/route`);
}
