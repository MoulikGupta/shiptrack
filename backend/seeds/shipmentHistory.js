// Builds and inserts a shipment together with a believable event history.
// Used by the demo seed and by tests that need shipments in a given status.
const { STATUS } = require('../src/modules/shipments/statuses');

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

// Hours after creation at which each step happens (before squeezing, see below).
const STEP_HOURS = {
  pickedUp: 6,
  inTransitVia: 20,
  outForDelivery: 60,
  delivered: 66,
  delayed: 30,
};

/**
 * The status path a shipment went through to reach finalStatus (follows the F-07 matrix).
 * "Picked up" is in_transit with remarks (decision D-04).
 * @returns {{ status: string, location: string, remarks: string|null, afterHours: number }[]}
 */
function buildStatusPath(finalStatus, { origin, destination, via, delayReason }) {
  const created = { status: STATUS.CREATED, location: origin, remarks: null, afterHours: 0 };
  const pickedUp = {
    status: STATUS.IN_TRANSIT,
    location: origin,
    remarks: 'Picked up',
    afterHours: STEP_HOURS.pickedUp,
  };
  const atVia = { status: STATUS.IN_TRANSIT, location: via, remarks: null, afterHours: STEP_HOURS.inTransitVia };
  const outForDelivery = {
    status: STATUS.OUT_FOR_DELIVERY,
    location: destination,
    remarks: null,
    afterHours: STEP_HOURS.outForDelivery,
  };
  const delivered = {
    status: STATUS.DELIVERED,
    location: destination,
    remarks: 'Delivered to consignee',
    afterHours: STEP_HOURS.delivered,
  };
  const delayed = { status: STATUS.DELAYED, location: via, remarks: delayReason, afterHours: STEP_HOURS.delayed };

  const paths = {
    [STATUS.CREATED]: [created],
    [STATUS.IN_TRANSIT]: [created, pickedUp, atVia],
    [STATUS.OUT_FOR_DELIVERY]: [created, pickedUp, atVia, outForDelivery],
    [STATUS.DELIVERED]: [created, pickedUp, atVia, outForDelivery, delivered],
    [STATUS.DELAYED]: [created, pickedUp, atVia, delayed],
  };
  return paths[finalStatus];
}

/**
 * Gives each step a real time. If the whole path would end in the future,
 * the steps are squeezed so the last one happens a minute before `now`.
 */
function scheduleEvents(path, createdAt, now) {
  const lastHours = path[path.length - 1].afterHours;
  const availableMs = now.getTime() - MINUTE_MS - createdAt.getTime();
  const squeeze = lastHours > 0 ? Math.min(1, availableMs / (lastHours * HOUR_MS)) : 1;
  return path.map((step) => ({
    status: step.status,
    location: step.location,
    remarks: step.remarks,
    eventTime: new Date(createdAt.getTime() + step.afterHours * HOUR_MS * squeeze),
  }));
}

/**
 * Inserts one shipment and its events. status, current_location and updated_at are
 * copied from the last event (ARCHITECTURE.md §5.2 invariant 1).
 * @param db the pool or a transaction client
 * @returns {Promise<number>} the new shipment id
 */
async function insertShipmentWithEvents(db, shipment, events, userId) {
  const last = events[events.length - 1];
  const { rows } = await db.query(
    `INSERT INTO shipments (origin, destination, consignee, weight_kg, status, current_location,
                            expected_delivery_date, created_by, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id::int AS id`,
    [
      shipment.origin,
      shipment.destination,
      shipment.consignee,
      shipment.weightKg,
      last.status,
      last.location,
      shipment.expectedDeliveryDate ?? null,
      userId,
      events[0].eventTime,
      last.eventTime,
    ],
  );
  const shipmentId = rows[0].id;
  for (const event of events) {
    await db.query(
      `INSERT INTO shipment_events (shipment_id, status, location, remarks, event_time, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [shipmentId, event.status, event.location, event.remarks, event.eventTime, userId],
    );
  }
  return shipmentId;
}

module.exports = { buildStatusPath, scheduleEvents, insertShipmentWithEvents };
