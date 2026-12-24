const config = require('../../config/env');
const AppError = require('../../utils/AppError');
const { withTransaction } = require('../../db/transaction');
const realtime = require('../realtime/publisher');
const { LIVE_EVENTS } = require('../realtime/events');
const metrics = require('../metrics/metrics');
const hubsService = require('../hubs/service');
const { todayString } = require('../../utils/dates');
const { toCsvRow } = require('../../utils/csv');
const idempotency = require('../idempotency/service');
const audit = require('../audit/service');
const { AUDIT_ACTIONS, ENTITY_TYPES } = require('../audit/actions');
const repository = require('./repository');
const { STATUS, STATUS_LABELS } = require('./statuses');
const { canTransition } = require('./transitions');
const routeRepository = require('../routePlan/repository');
const { describeRoute } = require('../routePlan/progress');
const { auditView } = require('../routePlan/auditView');
const { findAtRiskIds } = require('../routePlan/atRisk');

// An event time may be a little ahead of the server clock (clock drift), but not more (F-07 §4).
const MAX_FUTURE_MS = 5 * 60 * 1000;

/** With ?atRisk=true the list (and export) is limited to the at-risk ids (A-16). */
function withAtRiskFilter(filters, atRiskIds) {
  return filters.atRisk ? { ...filters, onlyIds: [...atRiskIds] } : filters;
}

/** One page of shipments; each row says whether it is at risk (A-16), for the list badge. */
async function listShipments(filters) {
  const atRiskIds = await findAtRiskIds();
  const { rows, total } = await repository.listShipments(withAtRiskFilter(filters, atRiskIds), config.appTimezone);
  return {
    shipments: rows.map((row) => ({ ...row, atRisk: atRiskIds.has(row.id) })),
    meta: {
      page: filters.page,
      pageSize: filters.pageSize,
      total,
      totalPages: Math.ceil(total / filters.pageSize),
    },
  };
}

// CSV columns, in order (IMPLEMENTATION.md E-05).
const EXPORT_HEADER = [
  'shipment_no',
  'origin',
  'destination',
  'consignee',
  'weight_kg',
  'status',
  'expected_delivery_date',
  'created_by',
  'created_at',
];

/**
 * Writes all shipments matching the list filters as CSV (no pagination), batch by batch.
 * The read runs in one REPEATABLE READ transaction, so the file is a consistent snapshot even
 * if shipments change while it downloads.
 * @param {(text: string) => Promise<void>} write sends a piece of the file; waits if the client is slow
 */
async function exportShipmentsCsv(filters, write) {
  const exportFilters = filters.atRisk ? withAtRiskFilter(filters, await findAtRiskIds()) : filters;
  await write(toCsvRow(EXPORT_HEADER));
  await withTransaction(async (client) => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    await repository.forEachShipmentForExport(client, exportFilters, config.appTimezone, async (rows) => {
      // created_at comes back as a Date; ISO 8601 in UTC is unambiguous in any spreadsheet.
      const lines = rows.map((row) =>
        toCsvRow(EXPORT_HEADER.map((column) => row[column]).with(-1, row.created_at.toISOString())),
      );
      await write(lines.join(''));
    });
  });
}

/** File name for the export, dated in APP_TIMEZONE: shipments-2026-12-21.csv */
function exportFileName() {
  return `shipments-${todayString(config.appTimezone)}.csv`;
}

/** @param [db] a transaction client, to read the shipment inside a transaction (A-04) */
async function getShipmentWithEvents(id, db) {
  const shipment = await repository.findShipmentById(id, db);
  if (!shipment) {
    throw new AppError(404, 'NOT_FOUND', 'Shipment not found');
  }
  const events = await repository.findEventsByShipmentId(id, db);
  // A-16: planned stops with progress and predicted arrival, or null without a plan.
  const stops = await routeRepository.findStops(id, db);
  const route = describeRoute(stops, { ...shipment, events }, new Date(), config.appTimezone);
  return { ...shipment, events, route };
}

// Rules that need reference data or "today", so they live here rather than in the Zod schema.
async function checkCreateRules({ origin, destination, expectedDeliveryDate }) {
  const details = [];
  const activeHubs = await hubsService.getActiveHubNames([origin, destination]);
  if (!activeHubs.has(origin)) {
    details.push({ field: 'origin', message: `Origin "${origin}" is not a known hub` });
  }
  if (!activeHubs.has(destination)) {
    details.push({ field: 'destination', message: `Destination "${destination}" is not a known hub` });
  }
  if (expectedDeliveryDate && expectedDeliveryDate < todayString(config.appTimezone)) {
    details.push({ field: 'expectedDeliveryDate', message: 'Expected delivery date cannot be in the past' });
  }
  if (details.length > 0) {
    throw new AppError(400, 'VALIDATION_ERROR', details[0].message, details);
  }
}

/**
 * Creates a shipment with its first event (F-04). With an Idempotency-Key (A-04) a repeat of the
 * same request returns the first answer instead of creating a second shipment.
 * @param {{ key?: string, methodPath: string }} idempotency
 * @param context audit facts from audit.contextFrom(req) (A-02); a replay writes no second entry
 * @returns {Promise<{ data: object, replayed: boolean }>}
 */
async function createShipment(input, user, { key, methodPath }, context) {
  const request = { userId: user.id, key, methodPath, body: input, status: 201 };
  // One transaction: the shipment, its first event and the key are saved together or not at all.
  // The rules are checked inside, so a replay returns the stored answer even if, say, the ETA is now past.
  const result = await idempotency.runOnce(request, async (client) => {
    await checkCreateRules(input);
    // The signed-in user is recorded as the creator.
    const shipmentId = await repository.insertShipmentWithFirstEvent(client, input, user.id);
    const shipment = await getShipmentWithEvents(shipmentId, client);
    const { events, ...fields } = shipment;
    await audit.record(client, context, {
      action: AUDIT_ACTIONS.SHIPMENT_CREATE,
      entityType: ENTITY_TYPES.SHIPMENT,
      entityId: shipmentId,
      after: fields,
    });
    await realtime.publish(client, LIVE_EVENTS.SHIPMENT_CREATED, liveFacts(shipment), user);
    return shipment;
  });
  if (!result.replayed) metrics.shipmentsCreated.inc({ source: 'single' }); // A-08, after commit
  return result;
}

// What a live update says about a shipment (A-10): enough to refresh the right screens, nothing private.
function liveFacts({ id, shipmentNo, status }) {
  return { shipmentId: id, shipmentNo, status };
}

function validationError(field, message) {
  return new AppError(400, 'VALIDATION_ERROR', message, [{ field, message }]);
}

/**
 * Adds a tracking event; the only way a status changes (F-07). Idempotency as in createShipment.
 * @returns {Promise<{ data: { event: object, shipment: object }, replayed: boolean }>}
 */
async function addEvent(shipmentId, input, user, { key, methodPath }, context) {
  const request = { userId: user.id, key, methodPath, body: input, status: 201 };
  const result = await idempotency.runOnce(request, async (client) => {
    const { eventId, previousStatus } = await insertEvent(client, shipmentId, input, user);
    const { events, ...shipment } = await getShipmentWithEvents(shipmentId, client);
    const event = events.find((item) => item.id === eventId);
    // Logged against the shipment, so its Activity filter shows the whole story (A-02).
    await audit.record(client, context, {
      action: AUDIT_ACTIONS.EVENT_ADD,
      entityType: ENTITY_TYPES.SHIPMENT,
      entityId: shipmentId,
      before: { status: previousStatus },
      after: {
        eventId,
        status: event.status,
        location: event.location,
        remarks: event.remarks,
        recipientName: event.recipientName,
        eventTime: event.eventTime,
      },
    });
    await realtime.publish(client, LIVE_EVENTS.EVENT_ADDED, liveFacts(shipment), user);
    return { event, shipment };
  });
  if (!result.replayed) metrics.eventsAdded.inc({ status: result.data.event.status }); // A-08
  return result;
}

// The checks and inserts of addEvent, inside its transaction.
// @returns {Promise<{ eventId: number, previousStatus: string }>}
async function insertEvent(client, shipmentId, input, user) {
  const activeHubs = await hubsService.getActiveHubNames([input.location]);
  if (!activeHubs.has(input.location)) {
    throw validationError('location', `Location "${input.location}" is not a known hub`);
  }
  const eventTime = input.eventTime ? new Date(input.eventTime) : new Date();
  if (eventTime.getTime() > Date.now() + MAX_FUTURE_MS) {
    throw validationError('eventTime', 'Event time cannot be in the future');
  }

  const current = await repository.lockShipment(client, shipmentId);
  if (!current) {
    throw new AppError(404, 'NOT_FOUND', 'Shipment not found');
  }
  if (!canTransition(current.status, input.status)) {
    throw new AppError(
      409,
      'INVALID_STATUS_TRANSITION',
      `Cannot change status from ${STATUS_LABELS[current.status]} to ${STATUS_LABELS[input.status]}`,
    );
  }
  // No back-dating before the latest event, so the timeline order stays true (D-09).
  if (eventTime < current.lastEventTime) {
    throw validationError('eventTime', 'Event time cannot be earlier than the latest event');
  }
  // apiKeyId: set when a partner's API key posts the event (A-15).
  const eventId = await repository.insertEventAndUpdateShipment(
    client,
    shipmentId,
    { ...input, eventTime },
    user.id,
    user.apiKeyId ?? null,
  );
  return { eventId, previousStatus: current.status };
}

/**
 * Edits shipment details (F-06). Status changes only through events. Origin and destination
 * are locked once the shipment has left "created", so the history stays consistent.
 * `version` is the version the user's form started from (A-03). If someone else saved or added an event
 * since, the versions differ: answer 409 STALE_VERSION with the latest shipment instead of overwriting.
 */
// Shipment fields worth comparing in the audit log (timestamps and creator never change on an edit).
function editableView({ origin, destination, consignee, weightKg, expectedDeliveryDate, version }) {
  return { origin, destination, consignee, weightKg, expectedDeliveryDate, version };
}

/**
 * @param user the signed-in user (named in the live update, A-10)
 * @param context audit facts from audit.contextFrom(req) (A-02)
 */
async function updateShipment(shipmentId, { version, ...changes }, user, context) {
  const stale = await withTransaction(async (client) => {
    // The row lock makes check-then-update safe: a second save waits here until the first commits.
    const current = await repository.lockShipment(client, shipmentId);
    if (!current) {
      throw new AppError(404, 'NOT_FOUND', 'Shipment not found');
    }
    if (current.version !== version) {
      return true;
    }
    const lockedField = ['origin', 'destination'].find(
      (field) => field in changes && changes[field] !== current[field],
    );
    if (lockedField && current.status !== STATUS.CREATED) {
      throw new AppError(
        409,
        'LOCKED_FIELD',
        `${lockedField === 'origin' ? 'Origin' : 'Destination'} cannot be changed after the shipment has left its origin`,
        [{ field: lockedField, message: 'Locked after the shipment has left its origin' }],
      );
    }
    // Same checks as create, on the values the shipment will have after the edit.
    const merged = { origin: current.origin, destination: current.destination, ...changes };
    if (merged.origin === merged.destination) {
      throw validationError('destination', 'Destination must differ from origin');
    }
    await checkEditRules(changes);
    const before = await repository.findShipmentById(shipmentId, client);
    await repository.updateShipmentFields(client, shipmentId, changes);
    const after = await repository.findShipmentById(shipmentId, client);
    await audit.record(client, context, {
      action: AUDIT_ACTIONS.SHIPMENT_UPDATE,
      entityType: ENTITY_TYPES.SHIPMENT,
      entityId: shipmentId,
      ...audit.changedFields(editableView(before), editableView(after), ['version']),
    });
    // A-16: a plan must start at the origin and end at the destination, so a new end point voids it.
    if (before.origin !== after.origin || before.destination !== after.destination) {
      await clearRoutePlan(client, shipmentId, context);
    }
    await realtime.publish(client, LIVE_EVENTS.SHIPMENT_UPDATED, liveFacts(after), user);
    return false;
  });
  const { events, ...shipment } = await getShipmentWithEvents(shipmentId);
  if (stale) {
    const error = new AppError(
      409,
      'STALE_VERSION',
      'This shipment was changed by someone else. Review the latest details and try again.',
    );
    error.current = shipment; // the UI shows the latest values without another request
    throw error;
  }
  return shipment;
}

// Removes the planned route (if any) inside the caller's transaction, with its own audit entry.
async function clearRoutePlan(client, shipmentId, context) {
  const stops = await routeRepository.findStops(shipmentId, client);
  if (stops.length === 0) return;
  await routeRepository.deleteStops(client, shipmentId);
  await audit.record(client, context, {
    action: AUDIT_ACTIONS.ROUTE_CLEAR,
    entityType: ENTITY_TYPES.SHIPMENT,
    entityId: shipmentId,
    before: { stops: auditView(stops) },
    after: null,
  });
}

// Hub and date rules for the fields that are being changed.
async function checkEditRules({ origin, destination, expectedDeliveryDate }) {
  const names = [origin, destination].filter(Boolean);
  const activeHubs = names.length > 0 ? await hubsService.getActiveHubNames(names) : new Set();
  if (origin && !activeHubs.has(origin)) {
    throw validationError('origin', `Origin "${origin}" is not a known hub`);
  }
  if (destination && !activeHubs.has(destination)) {
    throw validationError('destination', `Destination "${destination}" is not a known hub`);
  }
  if (expectedDeliveryDate && expectedDeliveryDate < todayString(config.appTimezone)) {
    throw validationError('expectedDeliveryDate', 'Expected delivery date cannot be in the past');
  }
}

module.exports = {
  listShipments,
  exportShipmentsCsv,
  exportFileName,
  getShipmentWithEvents,
  createShipment,
  updateShipment,
  addEvent,
  liveFacts,
};
