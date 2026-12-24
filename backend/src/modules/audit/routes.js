const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const authenticate = require('../../middleware/authenticate');
const authorize = require('../../middleware/authorize');
const { ROLES } = require('../users/roles');
const schema = require('./schema');
const controller = require('./controller');

const router = express.Router();

// The audit log is admin only (ADVANCED_TRACK A-02).
router.use(authenticate, authorize(ROLES.ADMIN));
router.get('/', validate(schema.listEntries), asyncHandler(controller.list));

module.exports = router;
