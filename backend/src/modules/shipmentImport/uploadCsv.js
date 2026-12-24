// Reads the import file within the A-06 limit (1 MB).
const createUploadFile = require('../../middleware/uploadFile');
const { MAX_IMPORT_BYTES } = require('./readFile');

module.exports = createUploadFile({ maxBytes: MAX_IMPORT_BYTES, sizeMessage: 'The CSV file must be at most 1 MB' });
