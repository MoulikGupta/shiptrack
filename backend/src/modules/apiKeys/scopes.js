// What a partner API key may do (A-15). Same list as the CHECK in migration 015.
const SCOPES = Object.freeze({
  SHIPMENTS_READ: 'shipments:read', // list and read shipments
  EVENTS_WRITE: 'events:write', // add tracking events (same F-07 rules as a person)
});
const SCOPE_VALUES = Object.values(SCOPES);

module.exports = { SCOPES, SCOPE_VALUES };
