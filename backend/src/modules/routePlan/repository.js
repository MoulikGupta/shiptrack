// SQL for planned stops (A-16). Values always go in as $n parameters.
const { query } = require('../../db/pool');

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

module.exports = { findStops, replaceStops, deleteStops };
