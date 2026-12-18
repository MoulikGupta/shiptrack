// The single status table for the frontend (ARCHITECTURE.md §7.4).
// Values match the API; colours come from CSS variables in tokens.css.
export const STATUSES = Object.freeze([
  { key: 'created', label: 'Created', colorVar: '--status-created', order: 0 },
  { key: 'in_transit', label: 'In transit', colorVar: '--status-in-transit', order: 1 },
  { key: 'out_for_delivery', label: 'Out for delivery', colorVar: '--status-out-for-delivery', order: 2 },
  { key: 'delivered', label: 'Delivered', colorVar: '--status-delivered', order: 3 },
  { key: 'delayed', label: 'Delayed', colorVar: '--status-delayed', order: 4 },
]);

const BY_KEY = Object.fromEntries(STATUSES.map((status) => [status.key, status]));

/** @returns the status entry, or a neutral fallback so an unexpected value never crashes the UI */
export function getStatus(key) {
  return BY_KEY[key] ?? { key, label: key, colorVar: '--color-muted', order: Number.MAX_SAFE_INTEGER };
}

// The normal path a shipment moves along; "delayed" is not a step but a flag on one (IMPLEMENTATION.md §7.4).
export const PROGRESS_STEPS = Object.freeze(['created', 'in_transit', 'out_for_delivery', 'delivered']);

/**
 * Which step a shipment is on, as an index into PROGRESS_STEPS.
 * @param {string} status
 * @param {string} [delayedAt] for a delayed shipment, the last normal step it reached (default in_transit)
 */
export function getProgressStep(status, delayedAt = 'in_transit') {
  return PROGRESS_STEPS.indexOf(status === 'delayed' ? delayedAt : status);
}

/**
 * Statuses a new event may set, per current status (IMPLEMENTATION.md F-07 matrix).
 * Must match backend/src/modules/shipments/transitions.js; the server checks again (409).
 */
export const NEXT_STATUSES = Object.freeze({
  created: ['in_transit'],
  in_transit: ['in_transit', 'out_for_delivery', 'delayed', 'delivered'],
  out_for_delivery: ['delayed', 'delivered'],
  delayed: ['in_transit', 'out_for_delivery'],
  delivered: [],
});
