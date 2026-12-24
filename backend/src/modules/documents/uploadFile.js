// Reads a document upload within the E-04 limit (5 MB).
const createUploadFile = require('../../middleware/uploadFile');
const { MAX_FILE_BYTES } = require('./fileRules');

module.exports = createUploadFile({ maxBytes: MAX_FILE_BYTES, sizeMessage: 'File must be at most 5 MB' });
