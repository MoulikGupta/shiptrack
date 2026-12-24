// Picks the storage driver from STORAGE_DRIVER, so the rest of the app never knows where files live.
const config = require('../../../config/env');

function loadDriver() {
  if (config.storageDriver === 'local') {
    return require('./local');
  }
  // Fail at start-up, not on the first upload.
  throw new Error('STORAGE_DRIVER=s3 is not built yet (arrives with hosting); use local');
}

module.exports = loadDriver();
