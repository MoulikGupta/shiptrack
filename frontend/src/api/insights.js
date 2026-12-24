import { request } from './client';

/**
 * GET /api/insights?from&to (A-09): on-time %, lane transit times, hub dwell, weekly delay rate.
 * @param {{ from: string, to: string }} period inclusive YYYY-MM-DD dates
 * @returns {Promise<{ data: { from, to, onTime, lanes, hubDwell, delayTrend } }>}
 */
export function getInsights(period) {
  return request('GET', '/insights', { query: period });
}
