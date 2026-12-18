#!/usr/bin/env node
// Week 1 CLI: count shipments per status in a CSV file.
// Usage: node scripts/status-counts.js [path/to/file.csv]
// Default file: data/shipments.sample.csv
//
// Simple CSV only: one shipment per line, no quoted fields or commas inside values.
// Malformed rows are reported on stderr and skipped; the rest are still counted.

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_FILE = path.join(__dirname, '..', 'data', 'shipments.sample.csv');
const EXPECTED_HEADER = ['shipment_no', 'origin', 'destination', 'consignee', 'weight_kg', 'status'];

// Lifecycle order with display labels (same values as the API, ARCHITECTURE.md §6.1).
const STATUS_LABELS = {
  created: 'Created',
  in_transit: 'In transit',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  delayed: 'Delayed',
};

// Returns a problem description for a data row, or null when the row is valid.
function findRowProblem(fields) {
  if (fields.length !== EXPECTED_HEADER.length) {
    return `expected ${EXPECTED_HEADER.length} columns, found ${fields.length}`;
  }
  const [shipmentNo, , , , weightKg, status] = fields;
  if (!shipmentNo) {
    return 'shipment_no is empty';
  }
  const weight = Number(weightKg);
  if (weightKg === '' || !Number.isFinite(weight) || weight <= 0) {
    return `weight_kg "${weightKg}" is not a positive number`;
  }
  if (!(status in STATUS_LABELS)) {
    return `unknown status "${status}"`;
  }
  return null;
}

// Parses CSV text. Returns { counts, problems } or throws when the file itself is unusable.
function countStatuses(text) {
  const lines = text.split(/\r?\n/);
  const header = lines[0].split(',').map((h) => h.trim());
  if (header.join(',') !== EXPECTED_HEADER.join(',')) {
    throw new Error(`Unexpected header. Expected: ${EXPECTED_HEADER.join(',')}`);
  }

  const counts = Object.fromEntries(Object.keys(STATUS_LABELS).map((status) => [status, 0]));
  const problems = [];

  lines.slice(1).forEach((line, index) => {
    if (line.trim() === '') {
      return; // blank lines (e.g. at the end of the file) are fine
    }
    const lineNumber = index + 2; // +1 for the header, +1 because humans count from 1
    const fields = line.split(',').map((field) => field.trim());
    const problem = findRowProblem(fields);
    if (problem) {
      problems.push(`line ${lineNumber}: ${problem}`);
    } else {
      counts[fields[5]] += 1;
    }
  });

  return { counts, problems };
}

function main() {
  const file = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_FILE;

  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    const reason = err.code === 'ENOENT' ? 'file not found' : err.message;
    process.stderr.write(`Error: cannot read ${file}: ${reason}\n`);
    process.exit(1);
  }

  let result;
  try {
    result = countStatuses(text);
  } catch (err) {
    process.stderr.write(`Error: ${file}: ${err.message}\n`);
    process.exit(1);
  }

  for (const problem of result.problems) {
    process.stderr.write(`Skipped ${problem}\n`);
  }

  const total = Object.values(result.counts).reduce((sum, n) => sum + n, 0);
  const width = Math.max(...Object.values(STATUS_LABELS).map((label) => label.length)) + 2;
  process.stdout.write(`Status counts for ${path.relative(process.cwd(), file) || file}\n`);
  for (const [status, label] of Object.entries(STATUS_LABELS)) {
    process.stdout.write(`  ${label.padEnd(width)}${result.counts[status]}\n`);
  }
  process.stdout.write(`  ${'Total'.padEnd(width)}${total}\n`);
  if (result.problems.length > 0) {
    process.stdout.write(`  (${result.problems.length} malformed row(s) skipped)\n`);
  }
}

main();
