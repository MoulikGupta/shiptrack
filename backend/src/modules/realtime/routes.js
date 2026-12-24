const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const authenticate = require('../../middleware/authenticate');
const schema = require('./schema');
const controller = require('./controller');

const router = express.Router();

// Every role may listen: the events carry only data a viewer can already read (A-10).
router.post('/ticket', authenticate, controller.createTicket);
// No Authorization header here (EventSource cannot send one): the single-use ticket is the permission.
router.get('/', validate(schema.stream), asyncHandler(controller.stream));

module.exports = router;
