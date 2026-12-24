// Writes CSV text (RFC 4180) for files made in the browser: the import template and error report (A-06).
// Same rules as the backend export (backend/src/utils/csv.js).

// A spreadsheet runs a cell that starts with one of these as a formula ("CSV injection"); a leading '
// makes it plain text. Error messages can repeat what the user typed, so this matters here too.
const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]/;

/** @returns {string} one escaped cell */
export function toCsvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  if (NEEDS_QUOTES.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** @param {unknown[][]} rows @returns {string} CSV text, CRLF line ends */
export function toCsvText(rows) {
  return rows.map((row) => `${row.map(toCsvCell).join(',')}\r\n`).join('');
}
