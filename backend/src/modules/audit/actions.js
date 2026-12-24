// Every audit action and entity type in one place (A-02), so names never drift.
const AUDIT_ACTIONS = {
  USER_CREATE: 'user.create',
  USER_UPDATE: 'user.update', // name only
  USER_ROLE_CHANGE: 'user.role_change',
  USER_DEACTIVATE: 'user.deactivate',
  USER_REACTIVATE: 'user.reactivate',
  LOGIN_FAILED: 'auth.login_failed',
  ACCOUNT_LOCKED: 'auth.account_locked', // A-11: 5 failed sign-ins in a row
  PASSWORD_CHANGE: 'auth.password_change', // A-11
  REFRESH_REUSE: 'auth.refresh_reuse', // A-11: an already used refresh token came back (likely stolen)
  SHIPMENT_CREATE: 'shipment.create',
  SHIPMENT_UPDATE: 'shipment.update',
  SHIPMENT_IMPORT: 'shipment.import', // one entry per imported file (A-06); no entity id
  ROUTE_PLAN: 'shipment.route_plan', // A-16: planned route saved (before/after = the stops)
  ROUTE_CLEAR: 'shipment.route_clear', // A-16: removed by hand, or because origin/destination changed
  EVENT_ADD: 'event.add',
  DOCUMENT_UPLOAD: 'document.upload',
  DOCUMENT_DELETE: 'document.delete',
  API_KEY_CREATE: 'api_key.create', // A-15 (the key itself is never logged)
  API_KEY_REVOKE: 'api_key.revoke',
  WEBHOOK_CREATE: 'webhook.create', // A-14 (never the signing secret)
  WEBHOOK_UPDATE: 'webhook.update',
  WEBHOOK_DELETE: 'webhook.delete',
  WEBHOOK_REDELIVER: 'webhook.redeliver',
};
const AUDIT_ACTION_VALUES = Object.values(AUDIT_ACTIONS);

// Events and documents are logged against their shipment, so one filter shows a shipment's whole story.
const ENTITY_TYPES = { USER: 'user', SHIPMENT: 'shipment', API_KEY: 'api_key', WEBHOOK: 'webhook' };
const ENTITY_TYPE_VALUES = Object.values(ENTITY_TYPES);

module.exports = { AUDIT_ACTIONS, AUDIT_ACTION_VALUES, ENTITY_TYPES, ENTITY_TYPE_VALUES };
