// Reads one multipart upload (form field "file") into memory with multer, within a size limit,
// and turns multer's errors into the API's error format. Used by documents (E-04) and the
// shipment import (A-06).
const multer = require('multer');
const AppError = require('../utils/AppError');

/**
 * @param {{ maxBytes: number, sizeMessage: string }} limits sizeMessage is the 413 text, e.g. "File must be at most 5 MB"
 * @returns Express middleware that puts the file on req.file
 */
function createUploadFile({ maxBytes, sizeMessage }) {
  const readSingleFile = multer({
    storage: multer.memoryStorage(),
    // Busboy reads file names as latin1 by default; browsers send UTF-8 (e.g. Hindi file names).
    defParamCharset: 'utf8',
    limits: { fileSize: maxBytes, files: 1, fields: 0 },
  }).single('file');

  return function uploadFile(req, res, next) {
    readSingleFile(req, res, (err) => {
      // No file at all is left to the service, which knows the right message.
      if (!err) {
        return next();
      }
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return next(new AppError(413, 'PAYLOAD_TOO_LARGE', sizeMessage));
      }
      // Wrong field name, extra fields or files, or a broken multipart body.
      const message = 'Send exactly one file in the form field "file"';
      return next(new AppError(400, 'VALIDATION_ERROR', message, [{ field: 'file', message }]));
    });
  };
}

module.exports = createUploadFile;
