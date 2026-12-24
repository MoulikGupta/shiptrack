const service = require('./service');
const audit = require('../audit/service');

// PUT /api/shipments/:id/route (A-16): the whole plan; answers with the updated shipment detail.
async function save(req, res) {
  const shipment = await service.savePlan(req.params.id, req.body, req.user, audit.contextFrom(req));
  res.json({ data: shipment });
}

// DELETE /api/shipments/:id/route
async function clear(req, res) {
  await service.clearPlan(req.params.id, req.user, audit.contextFrom(req));
  res.status(204).end();
}

module.exports = { save, clear };
