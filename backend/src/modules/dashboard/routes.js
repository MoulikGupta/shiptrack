const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const authenticate = require('../../middleware/authenticate');
const controller = require('./controller');

const router = express.Router();

// All signed-in roles see the dashboard (decision D-10).
router.get('/summary', authenticate, asyncHandler(controller.summary));
router.get('/map', authenticate, asyncHandler(controller.map));
router.get('/hub-activity', authenticate, asyncHandler(controller.hubActivity));

module.exports = router;
