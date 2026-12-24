import { request } from './client';

/**
 * GET /api/dashboard/summary (ARCHITECTURE.md §6.3).
 * @returns {Promise<{ data: { totals, deliveriesPerDay, needsAttention, atRisk, recentActivity, hubLoad } }>}
 */
export function getDashboardSummary() {
  return request('GET', '/dashboard/summary');
}

/**
 * GET /api/dashboard/map (E-02): up to 100 shipments still on the move.
 * @returns {Promise<{ data: { id, shipmentNo, origin, destination, status, currentLocation, expectedDeliveryDate, atRisk }[] }>}
 */
export function getDashboardMap() {
  return request('GET', '/dashboard/map');
}

/**
 * GET /api/dashboard/hub-activity: per hub, events recorded today and shipments on the move there now
 * (the map's hub heat).
 * @returns {Promise<{ data: { hub, eventsToday, shipmentsHere }[] }>}
 */
export function getHubActivity() {
  return request('GET', '/dashboard/hub-activity');
}
