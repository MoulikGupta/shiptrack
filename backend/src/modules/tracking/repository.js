// SQL for the public tracking page (A-05). Selects ONLY the fields the public may see; consignee,
// weight, remarks, user names, ids and documents are never read here, so they cannot leak by mistake.
const { query } = require('../../db/pool');

/** @returns {Promise<object|null>} the public view of a shipment, events newest first */
async function findByTrackingCode(code) {
  const { rows } = await query(
    `SELECT s.shipment_no AS "shipmentNo", s.status, s.origin, s.destination,
            to_char(s.expected_delivery_date, 'YYYY-MM-DD') AS "expectedDeliveryDate",
            -- A-12: only whether proof of delivery exists; never the recipient's name or the files.
            (EXISTS (SELECT 1 FROM shipment_events e
                      WHERE e.shipment_id = s.id AND e.recipient_name IS NOT NULL)
             OR EXISTS (SELECT 1 FROM shipment_documents d
                         WHERE d.shipment_id = s.id AND d.kind = 'pod')) AS "proofOfDelivery",
            COALESCE(
              (SELECT json_agg(json_build_object('status', e.status, 'location', e.location, 'eventTime', e.event_time)
                               ORDER BY e.event_time DESC, e.id DESC)
                 FROM shipment_events e WHERE e.shipment_id = s.id),
              '[]'::json) AS events
       FROM shipments s
      WHERE s.tracking_code = $1`,
    [code],
  );
  return rows[0] ?? null;
}

/** Map positions of the given places (hub names are public reference data). */
async function findPlaces(names) {
  const { rows } = await query(
    'SELECT name, lat::float8 AS lat, lng::float8 AS lng FROM hubs WHERE name = ANY($1::text[]) ORDER BY name',
    [names],
  );
  return rows;
}

module.exports = { findByTrackingCode, findPlaces };
