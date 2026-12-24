const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const authenticate = require('../../middleware/authenticate');
const authorize = require('../../middleware/authorize');
const { ROLES } = require('../users/roles');
const schema = require('./schema');
const controller = require('./controller');

// /api/documents/... (E-04). Listing and uploading live under /api/shipments/:id/documents.
const router = express.Router();

// The signed link is the permission (like an S3 presigned URL), so this one route takes no token.
// Declared before router.use(authenticate) for that reason.
router.get('/:id/file', validate(schema.downloadFile), asyncHandler(controller.download));

router.use(authenticate);
router.get('/:id/download-url', validate(schema.documentIdParams), asyncHandler(controller.downloadUrl));
router.delete(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.OPERATOR),
  validate(schema.documentIdParams),
  asyncHandler(controller.remove),
);

module.exports = router;
