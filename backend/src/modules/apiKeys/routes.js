const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const authenticate = require('../../middleware/authenticate');
const authorize = require('../../middleware/authorize');
const { ROLES } = require('../users/roles');
const schema = require('./schema');
const controller = require('./controller');

// /api/api-keys (A-15): managing keys is for admins, signed in as a person (never with a key).
const router = express.Router();
router.use(authenticate, authorize(ROLES.ADMIN));

router.get('/', asyncHandler(controller.list));
router.post('/', validate(schema.createKey), asyncHandler(controller.create));
router.delete('/:id', validate(schema.keyIdParams), asyncHandler(controller.revoke));

module.exports = router;
