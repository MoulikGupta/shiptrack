// All SQL for shipments and their events (ARCHITECTURE.md §4.1, §6.4).
// Every value from the user goes in as a $n parameter. Column names in ORDER BY
// come only from the SORT_COLUMNS whitelist below, never from the request.
const { query } = require('../../db/pool');
const { STATUS, STATUS_VALUES } = require('./statuses');

// Columns of the API's Shipment object (ARCHITECTURE.md §6.3), in camelCase.
const SHIPMENT_COLUMNS = `
  s.id::int AS id,
  s.shipment_no AS "shipmentNo",
  s.origin,
  s.destination,
  s.consignee,
  s.weight_kg::float8 AS "weightKg",
  s.status,
  s.current_location AS "currentLocation",
  to_char(s.expected_delivery_date, 'YYYY-MM-DD') AS "expectedDeliveryDate",
  json_build_object('id', u.id::int, 'name', u.name) AS "createdBy",
  s.created_at AS "createdAt",
  s.updated_at AS "updatedAt",
  s.version,
  s.tracking_code AS "trackingCode"`;

// Status in lifecycle order (F-03), built from the constants: CASE s.status WHEN 'created' THEN 0 ...
const STATUS_ORDER_SQL = `CASE s.status ${STATUS_VALUES.map((status, index) => `WHEN '${status}' THEN ${index}`).join(' ')} END`;

// sortBy value -> SQL expressions. ETA: delivered first ("Done"), then by date, no date last (F-03).
const SORT_COLUMNS = {
  createdAt: ['s.created_at'],
  // SHP-999 must come before SHP-1000, so compare length first.
  shipmentNo: ['length(s.shipment_no)', 's.shipment_no'],
  origin: ['s.origin'],
  consignee: ['s.consignee'],
  weightKg: ['s.weight_kg'],
  status: [STATUS_ORDER_SQL],
  expectedDeliveryDate: [
    `CASE WHEN s.status = '${STATUS.DELIVERED}' THEN 0 WHEN s.expected_delivery_date IS NOT NULL THEN 1 ELSE 2 END`,
    's.expected_delivery_date',
  ],
};

// In LIKE patterns % and _ are wildcards; escape them so a search for "50%" means the text "50%".
function escapeLike(text) {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

// Builds "WHERE ..." plus its parameters. Count and page queries share it (ARCHITECTURE.md §5.5).
function buildWhere({ q, status, from, to, onlyIds }, timeZone) {
  const conditions = [];
  const params = [];
  const addParam = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  if (q) {
    const pattern = addParam(`%${escapeLike(q)}%`);
    conditions.push(`(s.shipment_no ILIKE ${pattern} OR s.origin ILIKE ${pattern}
      OR s.destination ILIKE ${pattern} OR s.consignee ILIKE ${pattern})`);
  }
  if (status) {
    conditions.push(`s.status = ${addParam(status)}`);
  }
  // A-16 "at risk only": the ids come from routePlan/atRisk.js (an empty list matches nothing).
  if (onlyIds) {
    conditions.push(`s.id = ANY(${addParam(onlyIds)}::int[])`);
  }
  // Dates are calendar days in APP_TIMEZONE, both ends inclusive (ARCHITECTURE.md §6.4).
  if (from || to) {
    const tz = addParam(timeZone);
    if (from) {
      conditions.push(`s.created_at >= (${addParam(from)}::date)::timestamp AT TIME ZONE ${tz}`);
    }
    if (to) {
      conditions.push(`s.created_at < ((${addParam(to)}::date) + 1)::timestamp AT TIME ZONE ${tz}`);
    }
  }

  return { where: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

// "ORDER BY" columns for the list and the export. Tie-break on id so the order is stable across pages.
function buildOrderBy({ sortBy, sortDir }) {
  const direction = sortDir === 'asc' ? 'ASC' : 'DESC';
  return [...SORT_COLUMNS[sortBy], 's.id'].map((column) => `${column} ${direction}`).join(', ');
}

/** @returns {Promise<{ rows: object[], total: number }>} one page of matching shipments */
async function listShipments(filters, timeZone) {
  const { page, pageSize } = filters;
  const { where, params } = buildWhere(filters, timeZone);
  const orderBy = buildOrderBy(filters);

  const countResult = await query(`SELECT count(*)::int AS total FROM shipments s ${where}`, params);
  const pageResult = await query(
    `SELECT ${SHIPMENT_COLUMNS}
       FROM shipments s JOIN users u ON u.id = s.created_by
       ${where}
      ORDER BY ${orderBy}
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { rows: pageResult.rows, total: countResult.rows[0].total };
}

// Columns of the CSV export (E-05), in file order. Weight as text keeps its two decimals ("12.50").
const EXPORT_COLUMNS = `
  s.shipment_no, s.origin, s.destination, s.consignee, s.weight_kg::text AS weight_kg, s.status,
  to_char(s.expected_delivery_date, 'YYYY-MM-DD') AS expected_delivery_date,
  u.name AS created_by, s.created_at`;
// Rows fetched per round trip: big enough to be quick, small enough to keep memory flat.
const EXPORT_BATCH_SIZE = 500;

/**
 * Reads every shipment that matches the list filters, in the list's sort order, one batch at a time
 * through a database cursor, so a large export never holds all rows in memory (E-05).
 * @param client a client inside a transaction (a cursor only lives as long as its transaction)
 * @param {(rows: object[]) => Promise<void>} onBatch awaited before the next batch is fetched
 */
async function forEachShipmentForExport(client, filters, timeZone, onBatch) {
  const { where, params } = buildWhere(filters, timeZone);
  await client.query(
    `DECLARE shipment_export NO SCROLL CURSOR FOR
       SELECT ${EXPORT_COLUMNS}
         FROM shipments s JOIN users u ON u.id = s.created_by
         ${where}
        ORDER BY ${buildOrderBy(filters)}`,
    params,
  );
  for (;;) {
    const { rows } = await client.query(`FETCH ${EXPORT_BATCH_SIZE} FROM shipment_export`);
    if (rows.length === 0) {
      return;
    }
    await onBatch(rows);
  }
}

// db: the pool by default, or a transaction client to read rows the transaction has not committed yet.
const pool = { query };

async function findShipmentById(id, db = pool) {
  const { rows } = await db.query(
    `SELECT ${SHIPMENT_COLUMNS} FROM shipments s JOIN users u ON u.id = s.created_by WHERE s.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/** Events newest first: event_time desc, id desc (F-05). */
async function findEventsByShipmentId(shipmentId, db = pool) {
  const { rows } = await db.query(
    `SELECT e.id::int AS id, e.status, e.location, e.remarks, e.recipient_name AS "recipientName",
            e.event_time AS "eventTime",
            json_build_object('id', u.id::int, 'name', u.name) AS "createdBy",
            CASE WHEN k.id IS NULL THEN NULL ELSE json_build_object('id', k.id::int, 'name', k.name) END AS "apiKey"
       FROM shipment_events e JOIN users u ON u.id = e.created_by LEFT JOIN api_keys k ON k.id = e.api_key_id
      WHERE e.shipment_id = $1
      ORDER BY e.event_time DESC, e.id DESC`,
    [shipmentId],
  );
  return rows;
}

/**
 * Inserts the shipment and its first "created" event (F-04).
 * @param client a transaction client from withTransaction, so both inserts succeed or neither does
 * @returns {Promise<number>} the new shipment id
 */
async function insertShipmentWithFirstEvent(
  client,
  { origin, destination, consignee, weightKg, expectedDeliveryDate },
  userId,
) {
  // shipment_no comes from the sequence default: SHP-1001, SHP-1002, ...
  const { rows } = await client.query(
    `INSERT INTO shipments (origin, destination, consignee, weight_kg, status, current_location,
                            expected_delivery_date, created_by)
     VALUES ($1, $2, $3, $4, $5, $1, $6, $7)
     RETURNING id::int AS id`,
    [origin, destination, consignee, weightKg, STATUS.CREATED, expectedDeliveryDate ?? null, userId],
  );
  const shipmentId = rows[0].id;
  // now() is the transaction start time, so event_time equals the shipment's created_at.
  await client.query(
    `INSERT INTO shipment_events (shipment_id, status, location, event_time, created_by)
     VALUES ($1, $2, $3, now(), $4)`,
    [shipmentId, STATUS.CREATED, origin, userId],
  );
  return shipmentId;
}

/**
 * Locks the shipment row until the transaction ends (SELECT ... FOR UPDATE), so two people
 * changing the same shipment at the same moment are handled one after the other (F-07 §9).
 * @returns {Promise<{ status: string, origin: string, destination: string, version: number, lastEventTime: Date }|null>}
 */
async function lockShipment(client, shipmentId) {
  const { rows } = await client.query(
    `SELECT s.status, s.origin, s.destination, s.version,
            (SELECT max(e.event_time) FROM shipment_events e WHERE e.shipment_id = s.id) AS "lastEventTime"
       FROM shipments s WHERE s.id = $1 FOR UPDATE`,
    [shipmentId],
  );
  return rows[0] ?? null;
}

// Editable columns: API field -> column. Only these can ever appear in the UPDATE below.
const EDITABLE_COLUMNS = {
  origin: 'origin',
  destination: 'destination',
  consignee: 'consignee',
  weightKg: 'weight_kg',
  expectedDeliveryDate: 'expected_delivery_date',
};

/**
 * Updates the given fields (F-06), sets updated_at and adds 1 to version (A-03).
 * Field names come from EDITABLE_COLUMNS only.
 */
async function updateShipmentFields(client, shipmentId, changes) {
  const fields = Object.keys(changes).filter((field) => field in EDITABLE_COLUMNS);
  const assignments = fields.map((field, index) => `${EDITABLE_COLUMNS[field]} = $${index + 2}`);
  await client.query(
    `UPDATE shipments SET ${[...assignments, 'updated_at = now()', 'version = version + 1'].join(', ')} WHERE id = $1`,
    [shipmentId, ...fields.map((field) => changes[field])],
  );
}

/**
 * Appends an event and copies its status/location onto the shipment (ARCHITECTURE.md §5.2 invariant 1).
 * The shipment changed, so its version goes up too (A-03): an edit opened before the event gets a 409.
 * @returns {Promise<number>} the new event id
 */
async function insertEventAndUpdateShipment(
  client,
  shipmentId,
  { status, location, remarks, recipientName, eventTime },
  userId,
  apiKeyId = null,
) {
  const { rows } = await client.query(
    `INSERT INTO shipment_events (shipment_id, status, location, remarks, recipient_name, event_time, created_by, api_key_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id::int AS id`,
    [shipmentId, status, location, remarks ?? null, recipientName ?? null, eventTime, userId, apiKeyId],
  );
  await client.query(
    'UPDATE shipments SET status = $2, current_location = $3, updated_at = now(), version = version + 1 WHERE id = $1',
    [shipmentId, status, location],
  );
  return rows[0].id;
}

module.exports = {
  listShipments,
  forEachShipmentForExport,
  findShipmentById,
  findEventsByShipmentId,
  insertShipmentWithFirstEvent,
  lockShipment,
  updateShipmentFields,
  insertEventAndUpdateShipment,
};
