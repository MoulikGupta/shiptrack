import { formatDateTime } from '../../utils/format';
import { DATE_RANGES, rangeToDates } from '../../utils/dateRange';

// Labels for the audit actions (backend: src/modules/audit/actions.js), in the order the filter shows them.
export const ACTION_LABELS = Object.freeze({
  'shipment.create': 'Shipment created',
  'shipment.update': 'Shipment edited',
  'shipment.import': 'Shipments imported',
  'shipment.route_plan': 'Route planned', // A-16
  'shipment.route_clear': 'Route removed',
  'api_key.create': 'API key created', // A-15
  'api_key.revoke': 'API key revoked',
  'webhook.create': 'Webhook added', // A-14
  'webhook.update': 'Webhook changed',
  'webhook.delete': 'Webhook deleted',
  'webhook.redeliver': 'Webhook delivery resent',
  'event.add': 'Tracking event added',
  'document.upload': 'Document uploaded',
  'document.delete': 'Document deleted',
  'user.create': 'User created',
  'user.update': 'User renamed',
  'user.role_change': 'Role changed',
  'user.deactivate': 'User deactivated',
  'user.reactivate': 'User reactivated',
  'auth.login_failed': 'Failed sign-in',
  'auth.account_locked': 'Account locked', // A-11
  'auth.password_change': 'Password changed',
  'auth.refresh_reuse': 'Reused session token (sessions ended)',
});

export const ENTITY_TYPES = ['shipment', 'user', 'api_key', 'webhook'];

// Field names in the before/after table.
export const FIELD_LABELS = Object.freeze({
  origin: 'Origin',
  destination: 'Destination',
  consignee: 'Consignee',
  weightKg: 'Weight (kg)',
  expectedDeliveryDate: 'Expected delivery',
  version: 'Version',
  status: 'Status',
  location: 'Location',
  remarks: 'Remarks',
  recipientName: 'Received by', // A-12
  kind: 'Kind',
  eventTime: 'Event time',
  fileName: 'File name',
  contentType: 'File type',
  sizeBytes: 'Size (bytes)',
  documentId: 'Document id',
  eventId: 'Event id',
  name: 'Name',
  email: 'Email',
  role: 'Role',
  isActive: 'Active',
  reason: 'Reason',
  count: 'Shipments',
  firstShipmentNo: 'First shipment',
  lastShipmentNo: 'Last shipment',
  minutes: 'Locked for (minutes)', // A-11
  otherSessionsSignedOut: 'Other sessions signed out',
  sessionsRevoked: 'Sessions ended',
  stops: 'Planned route', // A-16
  prefix: 'Key prefix', // A-15
  scopes: 'Permissions',
  url: 'URL', // A-14
  events: 'Events',
  deliveryId: 'Delivery',
  eventType: 'Event',
  previousStatus: 'Status before',
});

/**
 * Filters from the URL. Unknown values are ignored, so a hand-edited link never breaks the page.
 * @returns {{ action: string, range: string, entityType: string, entityId: string, page: number }}
 */
export function readActivityFilters(params) {
  const action = params.get('action') ?? '';
  const range = params.get('range') ?? '';
  const entityType = params.get('entityType') ?? '';
  const entityId = params.get('entityId') ?? '';
  const page = Number.parseInt(params.get('page') ?? '', 10);
  const validEntity = ENTITY_TYPES.includes(entityType) && /^[1-9]\d*$/.test(entityId);
  return {
    action: action in ACTION_LABELS ? action : '',
    range: DATE_RANGES.some((r) => r.key === range) ? range : '',
    entityType: validEntity ? entityType : '',
    entityId: validEntity ? entityId : '',
    page: page >= 1 ? page : 1,
  };
}

/** The API query for the filters (date preset → from/to in the browser's timezone). */
export function toApiQuery(filters, pageSize, today = new Date()) {
  const dates = rangeToDates(filters.range, today);
  return {
    action: filters.action || undefined,
    entityType: filters.entityType || undefined,
    entityId: filters.entityId || undefined,
    from: dates?.from,
    to: dates?.to,
    page: filters.page,
    pageSize,
  };
}

// A planned route (A-16) as "Delhi (20 Dec 2026, 10:00 am) → Mumbai (…)" instead of JSON.
const isStopList = (value) => Array.isArray(value) && value.every((stop) => stop?.hub && stop?.plannedArrival);

/** "—" for empty values, Yes/No for flags, a route as hubs with times, JSON for anything else nested. */
export function formatValue(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (isStopList(value) && value.length > 0) {
    return value.map((stop) => `${stop.hub} (${formatDateTime(stop.plannedArrival)})`).join(' → ');
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}
