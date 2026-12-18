const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const authenticate = require('../../middleware/authenticate');
const authorize = require('../../middleware/authorize');
const { ROLES } = require('./roles');
const schema = require('./schema');
const controller = require('./controller');

const router = express.Router();

// User management is admin only (IMPLEMENTATION.md §3).
router.use(authenticate, authorize(ROLES.ADMIN));

router.get('/', asyncHandler(controller.list));
router.post('/', validate(schema.createUser), asyncHandler(controller.create));
router.patch('/:id', validate(schema.updateUser), asyncHandler(controller.update));

module.exports = router;
