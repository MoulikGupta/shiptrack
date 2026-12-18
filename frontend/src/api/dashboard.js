import { request } from './client';

/**
 * GET /api/dashboard/summary (ARCHITECTURE.md §6.3).
 * @returns {Promise<{ data: { totals, deliveriesPerDay, needsAttention, recentActivity, hubLoad } }>}
 */
export function getDashboardSummary() {
  return request('GET', '/dashboard/summary');
}

/**
 * GET /api/dashboard/map (E-02): up to 100 shipments still on the move.
 * @returns {Promise<{ data: { id, shipmentNo, origin, destination, status, currentLocation }[] }>}
 */
export function getDashboardMap() {
  return request('GET', '/dashboard/map');
}
