// SQL for the dashboard (IMPLEMENTATION.md F-08 §5, ARCHITECTURE.md §6.4). Read-only.
const { query } = require('../../db/pool');
const { STATUS } = require('../shipments/statuses');

const DAYS_IN_CHART = 14;
const NEEDS_ATTENTION_LIMIT = 5;
const RECENT_ACTIVITY_LIMIT = 10;
const HUB_LOAD_LIMIT = 5;
const MAP_LIMIT = 100;

/** @returns {Promise<Record<string, number>>} { created: 6, in_transit: 8, ... } (missing statuses = 0) */
async function countByStatus() {
  const { rows } = await query('SELECT status, count(*)::int AS count FROM shipments GROUP BY status');
  return Object.fromEntries(rows.map((row) => [row.status, row.count]));
}

/**
 * Delivered events per calendar day in APP_TIMEZONE for the last 14 days, today included.
 * generate_series makes one row per day, so a day without deliveries comes back as 0.
 */
async function deliveriesPerDay(timeZone) {
  const { rows } = await query(
    `WITH days AS (
       SELECT generate_series(
                (now() AT TIME ZONE $1)::date - ($2::int - 1),
                (now() AT TIME ZONE $1)::date,
                interval '1 day'
              )::date AS day
     )
     SELECT to_char(d.day, 'YYYY-MM-DD') AS date, count(e.id)::int AS count
       FROM days d
       LEFT JOIN shipment_events e
         ON e.status = $3
        AND e.event_time >= d.day::timestamp AT TIME ZONE $1
        AND e.event_time < (d.day + 1)::timestamp AT TIME ZONE $1
      GROUP BY d.day
      ORDER BY d.day`,
    [timeZone, DAYS_IN_CHART, STATUS.DELIVERED],
  );
  return rows;
}

/** Up to 5 delayed shipments, most recently updated first, with the latest event's remarks. */
async function delayedShipments() {
  const { rows } = await query(
    `SELECT s.id::int AS id, s.shipment_no AS "shipmentNo", s.origin, s.destination,
            (SELECT e.remarks FROM shipment_events e
              WHERE e.shipment_id = s.id
              ORDER BY e.event_time DESC, e.id DESC LIMIT 1) AS remarks
       FROM shipments s
      WHERE s.status = $1
      ORDER BY s.updated_at DESC, s.id DESC
      LIMIT $2`,
    [STATUS.DELAYED, NEEDS_ATTENTION_LIMIT],
  );
  return rows;
}

/** The latest 10 events across all shipments. */
async function recentEvents() {
  const { rows } = await query(
    `SELECT e.id::int AS "eventId", u.name AS "userName", s.id::int AS "shipmentId",
            s.shipment_no AS "shipmentNo", e.status, e.location, e.event_time AS "eventTime"
       FROM shipment_events e
       JOIN shipments s ON s.id = e.shipment_id
       JOIN users u ON u.id = e.created_by
      ORDER BY e.event_time DESC, e.id DESC
      LIMIT $1`,
    [RECENT_ACTIVITY_LIMIT],
  );
  return rows;
}

/** Top 5 hubs by shipments still on the move (not delivered), by current location. */
async function hubLoad() {
  const { rows } = await query(
    `SELECT current_location AS hub, count(*)::int AS "activeShipments"
       FROM shipments
      WHERE status <> $1
      GROUP BY current_location
      ORDER BY count(*) DESC, current_location
      LIMIT $2`,
    [STATUS.DELIVERED, HUB_LOAD_LIMIT],
  );
  return rows;
}

/** Shipments still on the move for the network map (E-02): up to 100, most recently updated first. */
async function activeShipmentsForMap() {
  const { rows } = await query(
    `SELECT id::int AS id, shipment_no AS "shipmentNo", origin, destination, status, current_location AS "currentLocation",
            to_char(expected_delivery_date, 'YYYY-MM-DD') AS "expectedDeliveryDate"
       FROM shipments
      WHERE status <> $1
      ORDER BY updated_at DESC, id DESC
      LIMIT $2`,
    [STATUS.DELIVERED, MAP_LIMIT],
  );
  return rows;
}

/**
 * Activity per hub for the map's hub "heat" (E-02 extension): events recorded at the hub today
 * (a calendar day in APP_TIMEZONE: shipments arriving, leaving or delivered there) and shipments
 * on the move that are at the hub now. Only hubs with some activity are returned.
 */
async function hubActivity(timeZone) {
  const { rows } = await query(
    `WITH today_events AS (
       SELECT location AS hub, count(*)::int AS events
         FROM shipment_events
        WHERE event_time >= ((now() AT TIME ZONE $1)::date)::timestamp AT TIME ZONE $1
        GROUP BY location
     ), here_now AS (
       SELECT current_location AS hub, count(*)::int AS shipments
         FROM shipments
        WHERE status <> $2
        GROUP BY current_location
     )
     SELECT COALESCE(t.hub, h.hub) AS hub,
            COALESCE(t.events, 0) AS "eventsToday",
            COALESCE(h.shipments, 0) AS "shipmentsHere"
       FROM today_events t FULL JOIN here_now h ON h.hub = t.hub
      ORDER BY 2 DESC, 3 DESC, 1`,
    [timeZone, STATUS.DELIVERED],
  );
  return rows;
}

module.exports = {
  countByStatus,
  deliveriesPerDay,
  delayedShipments,
  recentEvents,
  hubLoad,
  activeShipmentsForMap,
  hubActivity,
};
