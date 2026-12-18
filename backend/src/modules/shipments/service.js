const config = require('../../config/env');
const AppError = require('../../utils/AppError');
const { withTransaction } = require('../../db/transaction');
const hubsService = require('../hubs/service');
const { todayString } = require('../../utils/dates');
const repository = require('./repository');
const { STATUS, STATUS_LABELS } = require('./statuses');
const { canTransition } = require('./transitions');

// An event time may be a little ahead of the server clock (clock drift), but not more (F-07 §4).
const MAX_FUTURE_MS = 5 * 60 * 1000;

async function listShipments(filters) {
  const { rows, total } = await repository.listShipments(filters, config.appTimezone);
  return {
    shipments: rows,
    meta: {
      page: filters.page,
      pageSize: filters.pageSize,
      total,
      totalPages: Math.ceil(total / filters.pageSize),
    },
  };
}

async function getShipmentWithEvents(id) {
  const shipment = await repository.findShipmentById(id);
  if (!shipment) {
    throw new AppError(404, 'NOT_FOUND', 'Shipment not found');
  }
  return { ...shipment, events: await repository.findEventsByShipmentId(id) };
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

async function createShipment(input, user) {
  await checkCreateRules(input);
  // One transaction: the shipment and its first event are saved together or not at all (F-04).
  // The signed-in user is recorded as the creator.
  const shipmentId = await withTransaction((client) => repository.insertShipmentWithFirstEvent(client, input, user.id));
  return getShipmentWithEvents(shipmentId);
}

function validationError(field, message) {
  return new AppError(400, 'VALIDATION_ERROR', message, [{ field, message }]);
}

/**
 * Adds a tracking event; the only way a status changes (F-07).
 * @returns {Promise<{ event: object, shipment: object }>}
 */
async function addEvent(shipmentId, input, user) {
  const activeHubs = await hubsService.getActiveHubNames([input.location]);
  if (!activeHubs.has(input.location)) {
    throw validationError('location', `Location "${input.location}" is not a known hub`);
  }
  const eventTime = input.eventTime ? new Date(input.eventTime) : new Date();
  if (eventTime.getTime() > Date.now() + MAX_FUTURE_MS) {
    throw validationError('eventTime', 'Event time cannot be in the future');
  }

  const eventId = await withTransaction(async (client) => {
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
    return repository.insertEventAndUpdateShipment(client, shipmentId, { ...input, eventTime }, user.id);
  });

  const shipment = await getShipmentWithEvents(shipmentId);
  const { events, ...shipmentFields } = shipment;
  return { event: events.find((event) => event.id === eventId), shipment: shipmentFields };
}

/**
 * Edits shipment details (F-06). Status changes only through events. Origin and destination
 * are locked once the shipment has left "created", so the history stays consistent.
 * Last write wins when two people edit at once (A-03 "version" is not built yet).
 */
async function updateShipment(shipmentId, changes) {
  await withTransaction(async (client) => {
    const current = await repository.lockShipment(client, shipmentId);
    if (!current) {
      throw new AppError(404, 'NOT_FOUND', 'Shipment not found');
    }
    const lockedField = ['origin', 'destination'].find((field) => field in changes && changes[field] !== current[field]);
    if (lockedField && current.status !== STATUS.CREATED) {
      throw new AppError(409, 'LOCKED_FIELD', `${lockedField === 'origin' ? 'Origin' : 'Destination'} cannot be changed after the shipment has left its origin`, [
        { field: lockedField, message: 'Locked after the shipment has left its origin' },
      ]);
    }
    // Same checks as create, on the values the shipment will have after the edit.
    const merged = { origin: current.origin, destination: current.destination, ...changes };
    if (merged.origin === merged.destination) {
      throw validationError('destination', 'Destination must differ from origin');
    }
    await checkEditRules(changes);
    await repository.updateShipmentFields(client, shipmentId, changes);
  });
  const { events, ...shipment } = await getShipmentWithEvents(shipmentId);
  return shipment;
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

module.exports = { listShipments, getShipmentWithEvents, createShipment, updateShipment, addEvent };
