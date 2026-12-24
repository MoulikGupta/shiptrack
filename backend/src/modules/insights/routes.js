const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const authenticate = require('../../middleware/authenticate');
const validate = require('../../middleware/validate');
const schema = require('./schema');
const controller = require('./controller');

const router = express.Router();

// All signed-in roles (A-09): the numbers are summaries of data every role can already read.
router.get('/', authenticate, validate(schema.getInsights), asyncHandler(controller.getInsights));

module.exports = router;
