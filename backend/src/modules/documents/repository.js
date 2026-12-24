// All SQL for shipment documents (E-04). Values always go in as $n parameters.
const { query } = require('../../db/pool');

// Columns of the API's Document object, in camelCase. storage_key stays inside the server.
const DOCUMENT_COLUMNS = `
  d.id::int AS id,
  d.shipment_id::int AS "shipmentId",
  d.file_name AS "fileName",
  d.content_type AS "contentType",
  d.size_bytes AS "sizeBytes",
  d.kind,
  json_build_object('id', u.id::int, 'name', u.name) AS "uploadedBy",
  d.created_at AS "createdAt"`;

async function shipmentExists(shipmentId) {
  const { rows } = await query('SELECT 1 FROM shipments WHERE id = $1', [shipmentId]);
  return rows.length > 0;
}

/** Newest first. */
async function listByShipment(shipmentId) {
  const { rows } = await query(
    `SELECT ${DOCUMENT_COLUMNS}
       FROM shipment_documents d JOIN users u ON u.id = d.uploaded_by
      WHERE d.shipment_id = $1
      ORDER BY d.created_at DESC, d.id DESC`,
    [shipmentId],
  );
  return rows;
}

/**
 * Locks the shipment row until the transaction ends, so two uploads at the same moment cannot
 * both pass the 20-documents check.
 * @returns {Promise<{ count: number, status: string }|null>} document count and shipment status, or null if no shipment
 */
async function lockShipmentAndCountDocuments(client, shipmentId) {
  const { rows } = await client.query('SELECT status FROM shipments WHERE id = $1 FOR UPDATE', [shipmentId]);
  if (rows.length === 0) {
    return null;
  }
  const count = await client.query('SELECT count(*)::int AS n FROM shipment_documents WHERE shipment_id = $1', [
    shipmentId,
  ]);
  return { count: count.rows[0].n, status: rows[0].status };
}

async function insertDocument(client, { shipmentId, fileName, contentType, sizeBytes, storageKey, uploadedBy, kind }) {
  const { rows } = await client.query(
    `WITH d AS (
       INSERT INTO shipment_documents (shipment_id, file_name, content_type, size_bytes, storage_key, uploaded_by, kind)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *
     )
     SELECT ${DOCUMENT_COLUMNS} FROM d JOIN users u ON u.id = d.uploaded_by`,
    [shipmentId, fileName, contentType, sizeBytes, storageKey, uploadedBy, kind],
  );
  return rows[0];
}

/** @returns {Promise<object|null>} the document plus its storageKey (for downloads) */
async function findById(id) {
  const { rows } = await query(
    `SELECT ${DOCUMENT_COLUMNS}, d.storage_key AS "storageKey"
       FROM shipment_documents d JOIN users u ON u.id = d.uploaded_by
      WHERE d.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/**
 * @param db a transaction client (the audit entry is written in the same transaction)
 * @returns {Promise<{ storageKey, shipmentId, fileName, contentType, sizeBytes }|null>} the deleted row, or null
 */
async function deleteById(id, db) {
  const { rows } = await db.query(
    `DELETE FROM shipment_documents WHERE id = $1
     RETURNING storage_key AS "storageKey", shipment_id::int AS "shipmentId", file_name AS "fileName",
               content_type AS "contentType", size_bytes AS "sizeBytes", kind`,
    [id],
  );
  return rows[0] ?? null;
}

module.exports = {
  shipmentExists,
  listByShipment,
  lockShipmentAndCountDocuments,
  insertDocument,
  findById,
  deleteById,
};
