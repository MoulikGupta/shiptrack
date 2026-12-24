// Turns an uploaded CSV file into shipment rows (ADVANCED_TRACK A-06). Problems with the file as
// a whole (not text, wrong columns, too many rows) are a 400; problems in single rows are not
// checked here (see validateRows.js).
const AppError = require('../../utils/AppError');
const { parseCsv } = require('../../utils/csv');

const MAX_IMPORT_BYTES = 1024 * 1024; // 1 MB
const MAX_IMPORT_ROWS = 1000;
// The template's columns, in this order; a file may list them in any order.
const COLUMNS = ['origin', 'destination', 'consignee', 'weight_kg', 'expected_delivery_date'];

const fileError = (message) => new AppError(400, 'VALIDATION_ERROR', message, [{ field: 'file', message }]);

function readText(buffer) {
  const text = buffer.toString('utf8');
  // U+FFFD appears where bytes were not valid UTF-8 (Excel's plain "CSV" on Windows is not UTF-8);
  // a NUL byte means a binary file such as .xlsx.
  if (text.includes('\uFFFD') || text.includes('\u0000')) {
    throw fileError('The file must be a CSV text file in UTF-8 (in Excel: Save As "CSV UTF-8")');
  }
  return text;
}

/** @returns {Record<string, number>} position of each column in the file */
function readHeader(header) {
  const names = header.map((name) => name.trim().toLowerCase());
  const missing = COLUMNS.filter((column) => !names.includes(column));
  const unknown = names.filter((name) => !COLUMNS.includes(name));
  const repeated = names.filter((name, index) => names.indexOf(name) !== index);
  if (missing.length > 0 || unknown.length > 0 || repeated.length > 0) {
    throw fileError(`The first row must be exactly these columns: ${COLUMNS.join(',')}`);
  }
  return Object.fromEntries(COLUMNS.map((column) => [column, names.indexOf(column)]));
}

/**
 * @param {{ buffer: Buffer } | undefined} file from multer
 * @returns {{ row: number, cellCount: number, values: Record<string, string> }[]} one entry per
 *   shipment row; `row` is the row number a spreadsheet shows (the header is row 1); values are trimmed
 */
function readShipmentRows(file) {
  if (!file) {
    throw fileError('Choose a CSV file to import');
  }
  let records;
  try {
    records = parseCsv(readText(file.buffer));
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw fileError(`The file is not valid CSV: ${err.message}`);
  }
  if (records.length === 0) {
    throw fileError('The file is empty');
  }
  const positions = readHeader(records[0]);
  const rows = records
    .map((cells, index) => ({
      row: index + 1,
      cellCount: cells.length,
      values: Object.fromEntries(COLUMNS.map((column) => [column, (cells[positions[column]] ?? '').trim()])),
      blank: cells.every((cell) => cell.trim() === ''),
    }))
    .slice(1)
    .filter((row) => !row.blank) // empty lines (often at the end of a file) are ignored
    .map(({ blank, ...row }) => row);

  if (rows.length === 0) {
    throw fileError('The file has no shipment rows under the header');
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    throw fileError(`A file can have at most ${MAX_IMPORT_ROWS} shipment rows (this one has ${rows.length})`);
  }
  return rows;
}

module.exports = { readShipmentRows, COLUMNS, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS };
