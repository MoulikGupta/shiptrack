// Planned routes (ADVANCED_TRACK A-16): save or remove a shipment's plan. Reading happens with the
// shipment detail (shipments/service.getShipmentWithEvents), which adds the calculated progress.
const AppError = require('../../utils/AppError');
const { withTransaction } = require('../../db/transaction');
const hubsService = require('../hubs/service');
const audit = require('../audit/service');
const { AUDIT_ACTIONS, ENTITY_TYPES } = require('../audit/actions');
const realtime = require('../realtime/publisher');
const { LIVE_EVENTS } = require('../realtime/events');
const shipmentsRepository = require('../shipments/repository');
const shipmentsService = require('../shipments/service');
const { STATUS } = require('../shipments/statuses');
const repository = require('./repository');
const { auditView } = require('./auditView');

function stopError(index, field, message) {
  return new AppError(400, 'VALIDATION_ERROR', message, [{ field: `stops.${index}.${field}`, message }]);
}

/** Locks the shipment row; 404 when missing, 409 once delivered (the plan is then history). */
async function lockPlannableShipment(client, shipmentId, verb) {
  const shipment = await shipmentsRepository.lockShipment(client, shipmentId);
  if (!shipment) throw new AppError(404, 'NOT_FOUND', 'Shipment not found');
  if (shipment.status === STATUS.DELIVERED) {
    throw new AppError(409, 'CONFLICT', `The route of a delivered shipment cannot be ${verb}`);
  }
  return shipment;
}

// First stop = origin, last = destination, every hub known and active.
async function checkStops(stops, shipment) {
  const last = stops.length - 1;
  if (stops[0].hub !== shipment.origin) {
    throw stopError(0, 'hub', `The route must start at the origin, ${shipment.origin}`);
  }
  if (stops[last].hub !== shipment.destination) {
    throw stopError(last, 'hub', `The route must end at the destination, ${shipment.destination}`);
  }
  const active = await hubsService.getActiveHubNames(stops.map((stop) => stop.hub));
  const unknown = stops.findIndex((stop) => !active.has(stop.hub));
  if (unknown !== -1) throw stopError(unknown, 'hub', `"${stops[unknown].hub}" is not a known hub`);
}

// Open pages reload the shipment (A-10).
async function publishChange(client, shipmentId, user) {
  const shipment = await shipmentsRepository.findShipmentById(shipmentId, client);
  await realtime.publish(client, LIVE_EVENTS.SHIPMENT_UPDATED, shipmentsService.liveFacts(shipment), user);
}

/**
 * Replaces the shipment's planned route. Last save wins: the row lock makes two saves run one after
 * the other, and each sends the whole plan.
 * @returns the shipment detail, with the new route
 */
async function savePlan(shipmentId, { stops }, user, context) {
  await withTransaction(async (client) => {
    const shipment = await lockPlannableShipment(client, shipmentId, 'changed');
    await checkStops(stops, shipment);
    const before = await repository.findStops(shipmentId, client);
    await repository.replaceStops(client, shipmentId, stops);
    await audit.record(client, context, {
      action: AUDIT_ACTIONS.ROUTE_PLAN,
      entityType: ENTITY_TYPES.SHIPMENT,
      entityId: shipmentId,
      before: before.length > 0 ? { stops: auditView(before) } : null,
      after: { stops: auditView(stops) },
    });
    await publishChange(client, shipmentId, user);
  });
  return shipmentsService.getShipmentWithEvents(shipmentId);
}

/** Removes the plan. Removing a plan that does not exist is not an error (DELETE is idempotent). */
async function clearPlan(shipmentId, user, context) {
  await withTransaction(async (client) => {
    await lockPlannableShipment(client, shipmentId, 'removed');
    const before = await repository.findStops(shipmentId, client);
    if (before.length === 0) return;
    await repository.deleteStops(client, shipmentId);
    await audit.record(client, context, {
      action: AUDIT_ACTIONS.ROUTE_CLEAR,
      entityType: ENTITY_TYPES.SHIPMENT,
      entityId: shipmentId,
      before: { stops: auditView(before) },
      after: null,
    });
    await publishChange(client, shipmentId, user);
  });
}

module.exports = { savePlan, clearPlan };
