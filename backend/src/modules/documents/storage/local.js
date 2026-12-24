// Storage driver that keeps document files in a folder on disk (E-04, development and tests).
// The S3 driver (with hosting) will offer the same three functions.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const config = require('../../../config/env');

// 'shipments/12/<uuid>' -> <UPLOAD_DIR>/shipments/12/<uuid>, refusing anything that would leave
// UPLOAD_DIR (keys are made by the app, so this is a second line of defence).
function filePath(key) {
  const full = path.resolve(config.uploadDir, key);
  if (!full.startsWith(config.uploadDir + path.sep)) {
    throw new Error(`Storage key outside the upload folder: ${key}`);
  }
  return full;
}

/** Saves the bytes under key. */
async function saveFile(key, buffer) {
  const full = filePath(key);
  await fsp.mkdir(path.dirname(full), { recursive: true });
  // 'wx' fails instead of overwriting if the (random) key already exists.
  await fsp.writeFile(full, buffer, { flag: 'wx' });
}

/** @returns {import('node:stream').Readable} the file's contents; emits an error if it is missing */
function openFile(key) {
  return fs.createReadStream(filePath(key));
}

/** Deletes the file; a file that is already gone is not an error. */
async function deleteFile(key) {
  await fsp.rm(filePath(key), { force: true });
}

module.exports = { saveFile, openFile, deleteFile };
