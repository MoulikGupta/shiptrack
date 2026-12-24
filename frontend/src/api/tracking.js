import { request } from './client';

/**
 * GET /api/public/track/:code (A-05, no sign-in): the public view of one shipment.
 * @returns {Promise<{ data: { shipmentNo, status, origin, destination, expectedDeliveryDate,
 *   events: {status, location, eventTime}[], places: {name, lat, lng}[] } }>}
 */
export function getPublicTracking(code) {
  return request('GET', `/public/track/${encodeURIComponent(code)}`);
}
