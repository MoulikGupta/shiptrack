// SQL for planned stops (A-16). Values always go in as $n parameters.
const { query } = require('../../db/pool');
const { STATUS } = require('../shipments/statuses');

// Same default as the other repositories: the shared pool, or a transaction client when one is passed.
const pool = { query };

/** Stops of one shipment in route order. */
async function findStops(shipmentId, db = pool) {
  const { rows } = await db.query(
    `SELECT seq, hub, planned_arrival AS "plannedArrival"
       FROM shipment_stops WHERE shipment_id = $1 ORDER BY seq`,
    [shipmentId],
  );
  return rows;
}

/** Replaces the whole plan. Call inside a transaction, after locking the shipment row. */
async function replaceStops(client, shipmentId, stops) {
  await client.query('DELETE FROM shipment_stops WHERE shipment_id = $1', [shipmentId]);
  // One INSERT for all stops: unnest turns the three arrays into rows.
  await client.query(
    `INSERT INTO shipment_stops (shipment_id, seq, hub, planned_arrival)
     SELECT $1, seq, hub, planned_arrival
       FROM unnest($2::smallint[], $3::varchar[], $4::timestamptz[]) AS s(seq, hub, planned_arrival)`,
    [
      shipmentId,
      stops.map((_, index) => index + 1),
      stops.map((stop) => stop.hub),
      stops.map((stop) => stop.plannedArrival),
    ],
  );
}

/** @returns {Promise<number>} how many stops were removed */
async function deleteStops(client, shipmentId) {
  const { rowCount } = await client.query('DELETE FROM shipment_stops WHERE shipment_id = $1', [shipmentId]);
  return rowCount;
}

/**
 * The only shipments that can be "at risk": not delivered, with an ETA and a plan (A-16).
 * Each row carries its stops (route order) and its events (newest first, like the detail),
 * so the at-risk rule in progress.js runs without one query per shipment.
 */
async function findPlannedOpenShipments() {
  const { rows } = await query(
    `SELECT s.id::int AS id, s.shipment_no AS "shipmentNo", s.origin, s.destination, s.status,
            to_char(s.expected_delivery_date, 'YYYY-MM-DD') AS "expectedDeliveryDate",
            (SELECT json_agg(json_build_object('seq', st.seq, 'hub', st.hub, 'plannedArrival', st.planned_arrival)
                             ORDER BY st.seq)
               FROM shipment_stops st WHERE st.shipment_id = s.id) AS stops,
            (SELECT json_agg(json_build_object('status', e.status, 'location', e.location, 'eventTime', e.event_time)
                             ORDER BY e.event_time DESC, e.id DESC)
               FROM shipment_events e WHERE e.shipment_id = s.id) AS events
       FROM shipments s
      WHERE s.status <> $1
        AND s.expected_delivery_date IS NOT NULL
        AND EXISTS (SELECT 1 FROM shipment_stops st WHERE st.shipment_id = s.id)`,
    [STATUS.DELIVERED],
  );
  return rows;
}

module.exports = { findStops, replaceStops, deleteStops, findPlannedOpenShipments };
