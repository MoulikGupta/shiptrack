// Input rules for documents (IMPLEMENTATION.md E-04, ARCHITECTURE.md §6.2).
const { z } = require('zod');
const { DOCUMENT_KINDS } = require('./fileRules');

const documentId = z.coerce
  .number({ error: 'Document id must be a number' })
  .int({ error: 'Document id must be a whole number' })
  .positive({ error: 'Document id must be a positive number' });

const documentIdParams = { params: z.object({ id: documentId }) };

// POST /api/shipments/:id/documents?kind=general|pod (E-04, A-12). The file comes as multipart.
const uploadDocument = {
  params: z.object({
    id: z.coerce
      .number({ error: 'Shipment id must be a number' })
      .int({ error: 'Shipment id must be a whole number' })
      .positive({ error: 'Shipment id must be a positive number' }),
  }),
  query: z
    .object({
      kind: z
        .enum(Object.values(DOCUMENT_KINDS), { error: 'kind must be general or pod' })
        .default(DOCUMENT_KINDS.GENERAL),
    })
    .strict(),
};

// GET /api/documents/:id/file?expires=…&signature=… (the signed link).
const downloadFile = {
  params: z.object({ id: documentId }),
  query: z.object({
    expires: z.coerce.number({ error: 'Invalid download link' }).int({ error: 'Invalid download link' }),
    signature: z.string().regex(/^[0-9a-f]{64}$/, { error: 'Invalid download link' }),
  }),
};

module.exports = { documentIdParams, downloadFile, uploadDocument };
