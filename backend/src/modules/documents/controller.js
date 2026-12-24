const { once } = require('node:events');
const { pipeline } = require('node:stream/promises');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const service = require('./service');
const audit = require('../audit/service');

// Controllers only translate between HTTP and the service (ARCHITECTURE.md §4.1).

async function list(req, res) {
  res.json({ data: await service.listDocuments(req.params.id) });
}

async function upload(req, res) {
  const document = await service.uploadDocument(
    req.params.id,
    req.file,
    req.user,
    audit.contextFrom(req),
    req.query.kind,
  );
  res.status(201).json({ data: document });
}

async function downloadUrl(req, res) {
  res.json({ data: await service.getDownloadLink(req.params.id) });
}

// 'Invoice 12.pdf' -> attachment; filename="Invoice 12.pdf"; filename*=UTF-8''Invoice%2012.pdf
// The plain name keeps only ASCII for old clients; filename* carries the real (e.g. Hindi) name.
function contentDisposition(fileName) {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

async function download(req, res) {
  const { document, stream } = await service.openSignedDownload(req.params.id, req.query.expires, req.query.signature);
  // Open the file before answering: a missing file must still get a normal 404 (pipeline would
  // instead destroy the response).
  try {
    await once(stream, 'open');
  } catch (err) {
    if (err.code === 'ENOENT') {
      // The record exists but the file is gone: worth a look, but for the user it is simply missing.
      logger.warn({ documentId: document.id }, 'Document file missing from storage');
      throw new AppError(404, 'NOT_FOUND', 'Document file not found');
    }
    throw err;
  }
  res.set({
    'Content-Type': document.contentType,
    'Content-Length': String(document.sizeBytes),
    'Content-Disposition': contentDisposition(document.fileName),
    'Cache-Control': 'private, no-store',
  });
  try {
    await pipeline(stream, res);
  } catch (err) {
    // The client cancelled the download: nothing to send and nobody to send it to.
    if (res.destroyed) {
      return;
    }
    throw err;
  }
}

async function remove(req, res) {
  await service.deleteDocument(req.params.id, audit.contextFrom(req));
  res.status(204).end();
}

module.exports = { list, upload, downloadUrl, download, remove };
