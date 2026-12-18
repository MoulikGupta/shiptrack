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
  s.updated_at AS "updatedAt"`;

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
function buildWhere({ q, status, from, to }, timeZone) {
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

/** @returns {Promise<{ rows: object[], total: number }>} one page of matching shipments */
async function listShipments(filters, timeZone) {
  const { page, pageSize, sortBy, sortDir } = filters;
  const { where, params } = buildWhere(filters, timeZone);
  const direction = sortDir === 'asc' ? 'ASC' : 'DESC';
  // Tie-break on id so the order is stable across pages.
  const orderBy = [...SORT_COLUMNS[sortBy], 's.id'].map((column) => `${column} ${direction}`).join(', ');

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

async function findShipmentById(id) {
  const { rows } = await query(
    `SELECT ${SHIPMENT_COLUMNS} FROM shipments s JOIN users u ON u.id = s.created_by WHERE s.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/** Events newest first: event_time desc, id desc (F-05). */
async function findEventsByShipmentId(shipmentId) {
  const { rows } = await query(
    `SELECT e.id::int AS id, e.status, e.location, e.remarks, e.event_time AS "eventTime",
            json_build_object('id', u.id::int, 'name', u.name) AS "createdBy"
       FROM shipment_events e JOIN users u ON u.id = e.created_by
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
async function insertShipmentWithFirstEvent(client, { origin, destination, consignee, weightKg, expectedDeliveryDate }, userId) {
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
 * @returns {Promise<{ status: string, origin: string, destination: string, lastEventTime: Date }|null>}
 */
async function lockShipment(client, shipmentId) {
  const { rows } = await client.query(
    `SELECT s.status, s.origin, s.destination,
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

/** Updates the given fields (F-06) and sets updated_at. Field names come from EDITABLE_COLUMNS only. */
async function updateShipmentFields(client, shipmentId, changes) {
  const fields = Object.keys(changes).filter((field) => field in EDITABLE_COLUMNS);
  const assignments = fields.map((field, index) => `${EDITABLE_COLUMNS[field]} = $${index + 2}`);
  await client.query(
    `UPDATE shipments SET ${[...assignments, 'updated_at = now()'].join(', ')} WHERE id = $1`,
    [shipmentId, ...fields.map((field) => changes[field])],
  );
}

/**
 * Appends an event and copies its status/location onto the shipment (ARCHITECTURE.md §5.2 invariant 1).
 * @returns {Promise<number>} the new event id
 */
async function insertEventAndUpdateShipment(client, shipmentId, { status, location, remarks, eventTime }, userId) {
  const { rows } = await client.query(
    `INSERT INTO shipment_events (shipment_id, status, location, remarks, event_time, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id::int AS id`,
    [shipmentId, status, location, remarks ?? null, eventTime, userId],
  );
  await client.query(
    'UPDATE shipments SET status = $2, current_location = $3, updated_at = now() WHERE id = $1',
    [shipmentId, status, location],
  );
  return rows[0].id;
}

module.exports = {
  listShipments,
  findShipmentById,
  findEventsByShipmentId,
  insertShipmentWithFirstEvent,
  lockShipment,
  updateShipmentFields,
  insertEventAndUpdateShipment,
};
