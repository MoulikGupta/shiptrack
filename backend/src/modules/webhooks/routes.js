const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const authenticate = require('../../middleware/authenticate');
const authorize = require('../../middleware/authorize');
const { ROLES } = require('../users/roles');
const schema = require('./schema');
const controller = require('./controller');

// /api/webhooks (A-14): admins only.
const router = express.Router();
router.use(authenticate, authorize(ROLES.ADMIN));

router.get('/', asyncHandler(controller.list));
router.post('/', validate(schema.createEndpoint), asyncHandler(controller.create));
// Declared before '/:id' routes so "deliveries" is never read as an endpoint id.
router.post('/deliveries/:id/redeliver', validate(schema.deliveryIdParams), asyncHandler(controller.redeliver));
router.patch('/:id', validate(schema.updateEndpoint), asyncHandler(controller.update));
router.delete('/:id', validate(schema.endpointIdParams), asyncHandler(controller.remove));
router.get('/:id/deliveries', validate(schema.listDeliveries), asyncHandler(controller.deliveries));

module.exports = router;
