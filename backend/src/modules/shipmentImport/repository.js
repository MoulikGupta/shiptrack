// SQL for the bulk import (A-06): all shipments and their "created" events in one statement,
// instead of 2 statements per row (1,000 rows would be 2,000 round trips to a remote database).
const { STATUS } = require('../shipments/statuses');

/**
 * Inserts the shipments in file order, each with its "created" event at the origin.
 * Must run inside the import's transaction.
 * @returns {Promise<{ id: number, shipmentNo: string }[]>} in file order
 */
async function insertShipmentsWithFirstEvents(client, inputs, userId) {
  const column = (name) => inputs.map((input) => input[name] ?? null);
  // unnest(...) WITH ORDINALITY turns the arrays back into rows and numbers them, so
  // shipment numbers (from the sequence) follow the order of the file.
  const { rows } = await client.query(
    `WITH new_shipments AS (
       INSERT INTO shipments (origin, destination, consignee, weight_kg, status, current_location,
                              expected_delivery_date, created_by)
       SELECT r.origin, r.destination, r.consignee, r.weight_kg, $6, r.origin, r.expected_delivery_date, $7
         FROM unnest($1::text[], $2::text[], $3::text[], $4::numeric[], $5::date[])
              WITH ORDINALITY AS r(origin, destination, consignee, weight_kg, expected_delivery_date, n)
        ORDER BY r.n
       RETURNING id, origin, shipment_no
     ), first_events AS (
       INSERT INTO shipment_events (shipment_id, status, location, event_time, created_by)
       SELECT id, $6, origin, now(), $7 FROM new_shipments
     )
     SELECT id::int AS id, shipment_no AS "shipmentNo" FROM new_shipments ORDER BY id`,
    [
      column('origin'),
      column('destination'),
      column('consignee'),
      column('weightKg'),
      column('expectedDeliveryDate'),
      STATUS.CREATED,
      userId,
    ],
  );
  return rows;
}

module.exports = { insertShipmentsWithFirstEvents };
