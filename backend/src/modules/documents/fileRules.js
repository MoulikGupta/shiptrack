// What a shipment document may be (IMPLEMENTATION.md E-04): PDF, JPEG or PNG, at most 5 MB,
// at most 20 per shipment, with a safe file name.
const path = require('node:path');

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_DOCUMENTS_PER_SHIPMENT = 20;
// What a document is for (A-12): any attachment, or proof of delivery (photo or signature).
const DOCUMENT_KINDS = Object.freeze({ GENERAL: 'general', POD: 'pod' });
const FILE_NAME_MAX = 200;

// The first bytes ("magic bytes") of each allowed type. The browser's declared type is easy to fake,
// so the content must match it too.
const FILE_TYPES = [
  { contentType: 'application/pdf', magic: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // "%PDF-"
  { contentType: 'image/jpeg', magic: [0xff, 0xd8, 0xff] },
  { contentType: 'image/png', magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
];
const ALLOWED_CONTENT_TYPES = FILE_TYPES.map((type) => type.contentType);

/** @returns {string|null} the content type the bytes really are, or null if not an allowed type */
function detectContentType(buffer) {
  const match = FILE_TYPES.find((type) => type.magic.every((byte, index) => buffer[index] === byte));
  return match ? match.contentType : null;
}

/**
 * Letters (\p{L}) with their combining marks (\p{M}, e.g. Hindi vowel signs), digits, space and . _ ( ) - are kept.
 * Makes an uploaded name safe to store and to send back in a download header: no folders,
 * no control or special characters, not starting with a dot, at most 200 characters (keeps the extension).
 */
function cleanFileName(originalName) {
  const base = String(originalName ?? '')
    .split(/[\\/]/)
    .pop();
  const cleaned = base
    .replace(/[^\p{L}\p{M}\p{N} ._()-]/gu, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  if (!cleaned) {
    return 'document';
  }
  if (cleaned.length <= FILE_NAME_MAX) {
    return cleaned;
  }
  const extension = path.extname(cleaned).slice(0, 10);
  return cleaned.slice(0, FILE_NAME_MAX - extension.length) + extension;
}

module.exports = {
  MAX_FILE_BYTES,
  MAX_DOCUMENTS_PER_SHIPMENT,
  DOCUMENT_KINDS,
  ALLOWED_CONTENT_TYPES,
  detectContentType,
  cleanFileName,
};
