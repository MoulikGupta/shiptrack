// CSV (RFC 4180): writing for the shipment export (IMPLEMENTATION.md E-05), reading for the
// bulk import (ADVANCED_TRACK A-06).

// A spreadsheet treats a cell starting with one of these as a formula ("CSV injection"), so a
// consignee named "=HYPERLINK(...)" could run when an admin opens the file. A leading ' makes
// the spreadsheet show the text as it is. = + - @ are the spec's list; tab and carriage return
// are added because the OWASP guidance names them too.
const FORMULA_START = /^[=+\-@\t\r]/;
// A cell with one of these must be wrapped in double quotes.
const NEEDS_QUOTES = /[",\r\n]/;

/** @param {unknown} value @returns {string} one escaped CSV cell */
function toCsvCell(value) {
  if (value === null || value === undefined) {
    return '';
  }
  let text = String(value);
  if (FORMULA_START.test(text)) {
    text = `'${text}`;
  }
  if (NEEDS_QUOTES.test(text)) {
    // Inside quotes, a " is written twice.
    text = `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** @param {unknown[]} values @returns {string} one CSV line, ending in CRLF as RFC 4180 asks */
function toCsvRow(values) {
  return `${values.map(toCsvCell).join(',')}\r\n`;
}

/**
 * Reads CSV text into rows of cells (RFC 4180): commas separate cells, a cell in double quotes may
 * contain commas, line breaks and "" (one quote). Lines end in CRLF or LF. A UTF-8 byte-order mark
 * (Excel's "CSV UTF-8" adds one) is dropped. One pass over the characters, so a 1 MB file is quick.
 * @param {string} text
 * @returns {string[][]} the rows; cells are returned exactly as written (not trimmed)
 * @throws {Error} when a quoted cell is never closed
 */
function parseCsv(text) {
  const input = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (inQuotes) {
      if (char === '"' && input[i + 1] === '"') {
        cell += '"';
        i += 1; // skip the second quote of ""
      } else if (char === '"') {
        inQuotes = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i += 1; // CRLF is one line break
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  if (inQuotes) {
    throw new Error('A quoted value is not closed');
  }
  // The last line may have no line break after it.
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

module.exports = { toCsvCell, toCsvRow, parseCsv };
