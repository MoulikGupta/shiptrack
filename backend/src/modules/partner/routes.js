// Partner API (ADVANCED_TRACK A-15): the few endpoints a carrier's system may call with an X-API-Key.
// They reuse the normal validation, controllers and services, so the F-07 rules (transitions, hubs,
// remarks, proof of delivery) and idempotency keys apply exactly as for a person.
const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const { createPartnerLimiter } = require('../../middleware/rateLimit');
const { authenticateApiKey, requireScope } = require('../apiKeys/middleware');
const { SCOPES } = require('../apiKeys/scopes');
const { readIdempotencyKey } = require('../idempotency/readKey');
const shipmentsSchema = require('../shipments/schema');
const shipmentsController = require('../shipments/controller');

/** A new router (with its own rate-limit counter) per app instance, like the tracking routes. */
function createPartnerRoutes() {
  const router = express.Router();
  // Key first, so the limit counts per key.
  router.use(authenticateApiKey, createPartnerLimiter());

  router.get(
    '/shipments',
    requireScope(SCOPES.SHIPMENTS_READ),
    validate(shipmentsSchema.listShipments),
    asyncHandler(shipmentsController.list),
  );
  router.get(
    '/shipments/:id',
    requireScope(SCOPES.SHIPMENTS_READ),
    validate(shipmentsSchema.shipmentIdParams),
    asyncHandler(shipmentsController.getById),
  );
  router.post(
    '/shipments/:id/events',
    requireScope(SCOPES.EVENTS_WRITE),
    readIdempotencyKey,
    validate(shipmentsSchema.addEvent),
    asyncHandler(shipmentsController.addEvent),
  );
  return router;
}

module.exports = createPartnerRoutes;
