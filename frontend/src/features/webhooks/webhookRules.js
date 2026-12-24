// Outbound webhooks (A-14): event names and form checks (the server checks again, including the
// private-address rules, which need DNS).
export const EVENT_OPTIONS = [
  { value: 'shipment.created', label: 'Shipment created' },
  { value: 'shipment.updated', label: 'Shipment edited (details or planned route)' },
  { value: 'event.added', label: 'Tracking event added' },
  { value: 'shipments.imported', label: 'Shipments imported from CSV' },
];

export const DELIVERY_STATUS_LABELS = { pending: 'Queued', delivered: 'Delivered', dead: 'Failed' };

/** @returns {Record<string, string>} errors by field */
export function validateWebhook({ url, events }) {
  const errors = {};
  const text = url.trim();
  if (!text) errors.url = 'Enter the URL';
  else if (!/^https:\/\/[^\s/]+/i.test(text)) errors.url = 'The URL must start with https://';
  if (events.length === 0) errors.events = 'Choose at least one event';
  return errors;
}
