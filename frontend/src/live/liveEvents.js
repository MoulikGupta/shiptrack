import { getStatus } from '../utils/status';

// Event names sent by the API (backend src/modules/realtime/events.js, A-10).
export const LIVE_EVENT_TYPES = ['shipment.created', 'shipment.updated', 'event.added', 'shipments.imported'];

// Waits before reconnecting after the stream drops: 1 s, 2 s, 5 s, 10 s, then every 30 s.
export const RECONNECT_DELAYS_MS = [1000, 2000, 5000, 10000, 30000];

/** @returns {string} the toast for a change someone else made */
export function describeLiveEvent({ type, shipmentNo, status, count, actorName }) {
  switch (type) {
    case 'shipment.created':
      return `${actorName} created ${shipmentNo}`;
    case 'shipment.updated':
      return `${actorName} edited ${shipmentNo}`;
    case 'event.added':
      return `${shipmentNo} is now ${getStatus(status).label} (${actorName})`;
    case 'shipments.imported':
      return `${actorName} imported ${count} shipment${count === 1 ? '' : 's'}`;
    default:
      return 'Shipments were updated';
  }
}
