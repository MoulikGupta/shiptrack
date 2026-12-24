const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const schema = require('./schema');
const authenticate = require('../../middleware/authenticate');
const authorize = require('../../middleware/authorize');
const { ROLES } = require('../users/roles');
const controller = require('./controller');
const { readIdempotencyKey } = require('../idempotency/readKey');
const documentsController = require('../documents/controller');
const uploadFile = require('../documents/uploadFile');
const documentsSchema = require('../documents/schema');
const importSchema = require('../shipmentImport/schema');
const importController = require('../shipmentImport/controller');
const uploadCsv = require('../shipmentImport/uploadCsv');
const routePlanSchema = require('../routePlan/schema');
const routePlanController = require('../routePlan/controller');

const router = express.Router();

// Every shipment route needs a signed-in user; viewers may only read (IMPLEMENTATION.md §3).
router.use(authenticate);

router.get('/', validate(schema.listShipments), asyncHandler(controller.list));
router.post(
  '/',
  authorize(ROLES.ADMIN, ROLES.OPERATOR),
  readIdempotencyKey,
  validate(schema.createShipment),
  asyncHandler(controller.create),
);
// Bulk import from CSV (A-06). The query is checked before the file is read.
router.post(
  '/import',
  authorize(ROLES.ADMIN, ROLES.OPERATOR),
  readIdempotencyKey,
  validate(importSchema.importShipments),
  uploadCsv,
  asyncHandler(importController.importShipments),
);
// Admin only (IMPLEMENTATION.md §3). Declared before '/:id', or Express would read "export.csv" as an id.
router.get('/export.csv', authorize(ROLES.ADMIN), validate(schema.listShipments), asyncHandler(controller.exportCsv));
router.get('/:id', validate(schema.shipmentIdParams), asyncHandler(controller.getById));
router.put(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.OPERATOR),
  validate(schema.updateShipment),
  asyncHandler(controller.update),
);
router.post(
  '/:id/events',
  authorize(ROLES.ADMIN, ROLES.OPERATOR),
  readIdempotencyKey,
  validate(schema.addEvent),
  asyncHandler(controller.addEvent),
);

// Planned route (A-16): read with the shipment detail; admins and operators save or remove it.
router.put(
  '/:id/route',
  authorize(ROLES.ADMIN, ROLES.OPERATOR),
  validate(routePlanSchema.savePlan),
  asyncHandler(routePlanController.save),
);
router.delete(
  '/:id/route',
  authorize(ROLES.ADMIN, ROLES.OPERATOR),
  validate(schema.shipmentIdParams),
  asyncHandler(routePlanController.clear),
);

// Documents of one shipment (E-04): everyone may list them; admins and operators may upload.
// authorize runs before uploadFile, so a viewer's upload is refused before the file is read.
router.get('/:id/documents', validate(schema.shipmentIdParams), asyncHandler(documentsController.list));
router.post(
  '/:id/documents',
  authorize(ROLES.ADMIN, ROLES.OPERATOR),
  validate(documentsSchema.uploadDocument),
  uploadFile,
  asyncHandler(documentsController.upload),
);

module.exports = router;
