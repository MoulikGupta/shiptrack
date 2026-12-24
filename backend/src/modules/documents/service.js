// Business rules for shipment documents (IMPLEMENTATION.md E-04).
const crypto = require('node:crypto');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const { withTransaction } = require('../../db/transaction');
const storage = require('./storage');
const repository = require('./repository');
const audit = require('../audit/service');
const { AUDIT_ACTIONS, ENTITY_TYPES } = require('../audit/actions');
const { createDownloadLink, isValidDownloadLink } = require('./downloadLinks');
const {
  MAX_DOCUMENTS_PER_SHIPMENT,
  DOCUMENT_KINDS,
  ALLOWED_CONTENT_TYPES,
  detectContentType,
  cleanFileName,
} = require('./fileRules');
const { STATUS } = require('../shipments/statuses');

const notFound = (what) => new AppError(404, 'NOT_FOUND', `${what} not found`);
const fileError = (message) => new AppError(400, 'VALIDATION_ERROR', message, [{ field: 'file', message }]);

async function listDocuments(shipmentId) {
  if (!(await repository.shipmentExists(shipmentId))) {
    throw notFound('Shipment');
  }
  return repository.listByShipment(shipmentId);
}

/**
 * Checks the file, saves it under a random key, then records it. If recording fails (unknown
 * shipment, 20 documents already, database error) the saved file is removed again.
 * @param {{ originalname: string, mimetype: string, size: number, buffer: Buffer } | undefined} file from multer
 */
// What the audit log keeps about a document (A-02): never its storage key.
function documentSummary(id, { fileName, contentType, sizeBytes, kind }) {
  return { documentId: id, fileName, contentType, sizeBytes, kind };
}

/**
 * @param context audit facts from audit.contextFrom(req) (A-02)
 * @param {string} [kind] 'general', or 'pod' (proof of delivery, A-12: only on a delivered shipment)
 */
async function uploadDocument(shipmentId, file, user, context, kind = DOCUMENT_KINDS.GENERAL) {
  if (!file) {
    throw fileError('Choose a file to upload');
  }
  if (!ALLOWED_CONTENT_TYPES.includes(file.mimetype)) {
    throw fileError('Only PDF, JPEG or PNG files are allowed');
  }
  if (detectContentType(file.buffer) !== file.mimetype) {
    throw fileError('The file content does not match its type (PDF, JPEG or PNG)');
  }

  const storageKey = `shipments/${shipmentId}/${crypto.randomUUID()}`;
  await storage.saveFile(storageKey, file.buffer);
  try {
    return await withTransaction(async (client) => {
      const shipment = await repository.lockShipmentAndCountDocuments(client, shipmentId);
      if (shipment === null) {
        throw notFound('Shipment');
      }
      if (kind === DOCUMENT_KINDS.POD && shipment.status !== STATUS.DELIVERED) {
        throw new AppError(409, 'CONFLICT', 'Proof of delivery can only be added to a delivered shipment');
      }
      if (shipment.count >= MAX_DOCUMENTS_PER_SHIPMENT) {
        throw new AppError(409, 'CONFLICT', `A shipment can have at most ${MAX_DOCUMENTS_PER_SHIPMENT} documents`);
      }
      const document = await repository.insertDocument(client, {
        shipmentId,
        fileName: cleanFileName(file.originalname),
        contentType: file.mimetype,
        sizeBytes: file.size,
        storageKey,
        uploadedBy: user.id,
        kind,
      });
      await audit.record(client, context, {
        action: AUDIT_ACTIONS.DOCUMENT_UPLOAD,
        entityType: ENTITY_TYPES.SHIPMENT,
        entityId: shipmentId,
        after: documentSummary(document.id, document),
      });
      return document;
    });
  } catch (err) {
    await storage.deleteFile(storageKey).catch((cleanupErr) => {
      logger.warn({ err: cleanupErr, storageKey }, 'Could not remove the file of a failed upload');
    });
    throw err;
  }
}

async function getDownloadLink(documentId) {
  if (!(await repository.findById(documentId))) {
    throw notFound('Document');
  }
  return createDownloadLink(documentId);
}

/** @returns {Promise<{ document: object, stream: import('node:stream').Readable }>} for a valid signed link */
async function openSignedDownload(documentId, expires, signature) {
  if (!isValidDownloadLink(documentId, expires, signature)) {
    throw new AppError(403, 'FORBIDDEN', 'This download link is invalid or has expired');
  }
  const document = await repository.findById(documentId);
  if (!document) {
    throw notFound('Document');
  }
  return { document, stream: storage.openFile(document.storageKey) };
}

/** Removes the record first, then the file: a left-over file is harmless, a record without a file is not. */
/** @param context audit facts from audit.contextFrom(req) (A-02) */
async function deleteDocument(documentId, context) {
  const { storageKey } = await withTransaction(async (client) => {
    const deleted = await repository.deleteById(documentId, client);
    if (!deleted) {
      throw notFound('Document');
    }
    await audit.record(client, context, {
      action: AUDIT_ACTIONS.DOCUMENT_DELETE,
      entityType: ENTITY_TYPES.SHIPMENT,
      entityId: deleted.shipmentId,
      before: documentSummary(documentId, deleted),
    });
    return deleted;
  });
  // The file goes only after the record is gone for good (committed).
  await storage.deleteFile(storageKey).catch((err) => {
    logger.warn({ err, storageKey }, 'Document record deleted but its file could not be removed');
  });
}

module.exports = { listDocuments, uploadDocument, getDownloadLink, openSignedDownload, deleteDocument };
