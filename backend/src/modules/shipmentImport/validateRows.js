// Checks every import row with the same rules as creating one shipment (F-04), and reports all
// problems at once as { row, field, message }, with field = the CSV column name (A-06).
const config = require('../../config/env');
const { todayString } = require('../../utils/dates');
const hubsService = require('../hubs/service');
const { createShipment } = require('../shipments/schema');
const { COLUMNS } = require('./readFile');

// API field name → CSV column name, so a message points at the column the user sees.
const COLUMN_OF = {
  origin: 'origin',
  destination: 'destination',
  consignee: 'consignee',
  weightKg: 'weight_kg',
  expectedDeliveryDate: 'expected_delivery_date',
};
const WEIGHT_TEXT = /^\d+(\.\d+)?$/;

/** CSV text → the body POST /api/shipments would receive. */
function toShipmentInput(values) {
  return {
    origin: values.origin,
    destination: values.destination,
    consignee: values.consignee,
    // "12.5" becomes 12.5; anything else stays text, so the schema reports "must be a positive number".
    weightKg: WEIGHT_TEXT.test(values.weight_kg) ? Number(values.weight_kg) : values.weight_kg || undefined,
    expectedDeliveryDate: values.expected_delivery_date || undefined,
  };
}

/**
 * @param {{ row: number, cellCount: number, values: object }[]} rows from readShipmentRows
 * @returns {Promise<{ inputs: object[], errors: { row: number, field: string, message: string }[] }>}
 *   inputs: the parsed shipments, in file order (only complete when errors is empty)
 */
async function validateRows(rows) {
  const names = [...new Set(rows.flatMap(({ values }) => [values.origin, values.destination]))];
  const activeHubs = await hubsService.getActiveHubNames(names);
  const today = todayString(config.appTimezone);
  const inputs = [];
  const errors = [];

  for (const { row, cellCount, values } of rows) {
    const add = (field, message) => errors.push({ row, field, message });
    if (cellCount !== COLUMNS.length) {
      add('row', `Row has ${cellCount} values; expected ${COLUMNS.length}`);
      continue;
    }
    const result = createShipment.body.safeParse(toShipmentInput(values));
    if (!result.success) {
      result.error.issues.forEach((issue) => add(COLUMN_OF[issue.path[0]] ?? 'row', issue.message));
      continue;
    }
    // The rules that need the database or today's date, as in shipments/service checkCreateRules.
    const input = result.data;
    if (!activeHubs.has(input.origin)) add('origin', `Origin "${input.origin}" is not a known hub`);
    if (!activeHubs.has(input.destination)) add('destination', `Destination "${input.destination}" is not a known hub`);
    if (input.expectedDeliveryDate && input.expectedDeliveryDate < today) {
      add('expected_delivery_date', 'Expected delivery date cannot be in the past');
    }
    inputs.push(input);
  }
  return { inputs, errors };
}

module.exports = { validateRows };
