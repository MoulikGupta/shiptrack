// Bulk import of shipments from a CSV file (ADVANCED_TRACK A-06).
// Dry run: check everything, write nothing. Import: all rows or none, in one transaction.
const { createHash } = require('node:crypto');
const AppError = require('../../utils/AppError');
const audit = require('../audit/service');
const realtime = require('../realtime/publisher');
const { LIVE_EVENTS } = require('../realtime/events');
const metrics = require('../metrics/metrics');
const { AUDIT_ACTIONS, ENTITY_TYPES } = require('../audit/actions');
const idempotency = require('../idempotency/service');
const repository = require('./repository');
const { readShipmentRows } = require('./readFile');
const { validateRows } = require('./validateRows');

const MAX_FILE_NAME_IN_LOG = 255;

/**
 * Checks a file without saving anything.
 * @returns {Promise<{ total, valid, errors: {row, field, message}[], rows: {row, values}[] }>}
 *   rows: the values as read, so the screen can show a preview with the errors marked
 */
async function checkFile(file) {
  const rows = readShipmentRows(file);
  const { errors } = await validateRows(rows);
  const rowsWithErrors = new Set(errors.map((error) => error.row));
  return {
    total: rows.length,
    valid: rows.length - rowsWithErrors.size,
    errors,
    rows: rows.map(({ row, values }) => ({ row, values })),
  };
}

/**
 * Creates every shipment in the file, or none: a single bad row means 422 with the full error list.
 * With an Idempotency-Key (A-04), sending the same file again returns the first answer.
 * One audit entry for the whole batch (A-02).
 * @returns {Promise<{ data: { created: number, shipments: {id, shipmentNo}[] }, replayed: boolean }>}
 */
async function importFile(file, user, { key, methodPath }, context) {
  const rows = readShipmentRows(file);
  const fileHash = createHash('sha256').update(file.buffer).digest('hex');
  const request = { userId: user.id, key, methodPath, body: { fileHash }, status: 201 };

  const result = await idempotency.runOnce(request, async (client) => {
    // Checked inside the transaction (as in createShipment), so a replay is not re-checked.
    const { inputs, errors } = await validateRows(rows);
    if (errors.length > 0) {
      const rowCount = new Set(errors.map((error) => error.row)).size;
      throw new AppError(
        422,
        'IMPORT_INVALID',
        `${rowCount} of ${rows.length} rows have errors; nothing was imported`,
        errors,
      );
    }
    const shipments = await repository.insertShipmentsWithFirstEvents(client, inputs, user.id);
    await audit.record(client, context, {
      action: AUDIT_ACTIONS.SHIPMENT_IMPORT,
      entityType: ENTITY_TYPES.SHIPMENT,
      after: {
        fileName: file.originalname.slice(0, MAX_FILE_NAME_IN_LOG),
        count: shipments.length,
        firstShipmentNo: shipments[0].shipmentNo,
        lastShipmentNo: shipments.at(-1).shipmentNo,
      },
    });
    await realtime.publish(client, LIVE_EVENTS.SHIPMENTS_IMPORTED, { count: shipments.length }, user);
    return { created: shipments.length, shipments };
  });
  if (!result.replayed) metrics.shipmentsCreated.inc({ source: 'import' }, result.data.created); // A-08
  return result;
}

module.exports = { checkFile, importFile };
