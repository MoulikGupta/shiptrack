const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const authenticate = require('../../middleware/authenticate');
const controller = require('./controller');

const router = express.Router();

// All signed-in roles may read hubs (IMPLEMENTATION.md §3).
router.get('/', authenticate, asyncHandler(controller.list));

module.exports = router;
