import { request } from './client';

/** @param {{ page?, pageSize?, q?, status?, from?, to?, sortBy?, sortDir? }} params */
export function listShipments(params) {
  return request('GET', '/shipments', { query: params });
}

export function getShipment(id) {
  return request('GET', `/shipments/${encodeURIComponent(id)}`);
}

/** @param {{ origin, destination, consignee, weightKg, expectedDeliveryDate? }} input */
export function createShipment(input) {
  return request('POST', '/shipments', { body: input });
}

/**
 * POST /api/shipments/:id/events (F-07).
 * @param {{ status, location, remarks?, eventTime? }} input
 * @returns {Promise<{ data: { event, shipment } }>}
 */
export function addEvent(id, input) {
  return request('POST', `/shipments/${encodeURIComponent(id)}/events`, { body: input });
}

/**
 * PUT /api/shipments/:id (F-06) — only the fields that changed; null clears the delivery date.
 * @returns {Promise<{ data: object }>} the updated shipment (without events)
 */
export function updateShipment(id, changes) {
  return request('PUT', `/shipments/${encodeURIComponent(id)}`, { body: changes });
}
