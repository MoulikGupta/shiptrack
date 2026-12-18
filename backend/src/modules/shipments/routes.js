const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const schema = require('./schema');
const authenticate = require('../../middleware/authenticate');
const authorize = require('../../middleware/authorize');
const { ROLES } = require('../users/roles');
const controller = require('./controller');

const router = express.Router();

// Every shipment route needs a signed-in user; viewers may only read (IMPLEMENTATION.md §3).
router.use(authenticate);

router.get('/', validate(schema.listShipments), asyncHandler(controller.list));
router.post('/', authorize(ROLES.ADMIN, ROLES.OPERATOR), validate(schema.createShipment), asyncHandler(controller.create));
router.get('/:id', validate(schema.shipmentIdParams), asyncHandler(controller.getById));
router.put('/:id', authorize(ROLES.ADMIN, ROLES.OPERATOR), validate(schema.updateShipment), asyncHandler(controller.update));
router.post('/:id/events', authorize(ROLES.ADMIN, ROLES.OPERATOR), validate(schema.addEvent), asyncHandler(controller.addEvent));

module.exports = router;
