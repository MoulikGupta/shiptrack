import { toCsvText } from '../../utils/csv';

// The file's columns (backend: src/modules/shipmentImport/readFile.js) and their labels on screen.
export const IMPORT_COLUMNS = Object.freeze([
  { key: 'origin', label: 'Origin' },
  { key: 'destination', label: 'Destination' },
  { key: 'consignee', label: 'Consignee' },
  { key: 'weight_kg', label: 'Weight (kg)' },
  { key: 'expected_delivery_date', label: 'Expected delivery' },
]);
export const MAX_IMPORT_ROWS = 1000;
export const MAX_IMPORT_MB = 1;
export const IMPORT_INVALID_CODE = 'IMPORT_INVALID';

/** Template with the header and one example row (the date may be left empty). */
export function templateCsv() {
  return toCsvText([IMPORT_COLUMNS.map((column) => column.key), ['Delhi', 'Mumbai', 'Acme Traders', '12.5', '']]);
}

/** Error report: one line per problem, so it can be sorted and filtered in a spreadsheet. */
export function errorReportCsv(errors) {
  return toCsvText([['row', 'column', 'problem'], ...errors.map((error) => [error.row, error.field, error.message])]);
}

/** @returns {Map<number, { field: string, message: string }[]>} problems per row number */
export function errorsByRow(errors) {
  const byRow = new Map();
  for (const error of errors) {
    byRow.set(error.row, [...(byRow.get(error.row) ?? []), error]);
  }
  return byRow;
}
