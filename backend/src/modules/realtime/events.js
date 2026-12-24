// Live update events (ADVANCED_TRACK A-10): names in one place, so publisher and pages agree.
const CHANNEL = 'shiptrack_events'; // Postgres LISTEN/NOTIFY channel

const LIVE_EVENTS = Object.freeze({
  SHIPMENT_CREATED: 'shipment.created',
  SHIPMENT_UPDATED: 'shipment.updated',
  EVENT_ADDED: 'event.added',
  SHIPMENTS_IMPORTED: 'shipments.imported', // one event per CSV import instead of one per row
});

module.exports = { CHANNEL, LIVE_EVENTS };
