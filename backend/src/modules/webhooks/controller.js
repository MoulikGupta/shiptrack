const service = require('./service');
const audit = require('../audit/service');

async function list(req, res) {
  res.json({ data: await service.listEndpoints() });
}

async function create(req, res) {
  const endpoint = await service.createEndpoint(req.body, req.user, audit.contextFrom(req));
  // The only answer that contains the signing secret.
  res.set('Cache-Control', 'no-store').status(201).json({ data: endpoint });
}

async function update(req, res) {
  res.json({ data: await service.updateEndpoint(req.params.id, req.body, audit.contextFrom(req)) });
}

async function remove(req, res) {
  await service.deleteEndpoint(req.params.id, audit.contextFrom(req));
  res.status(204).end();
}

async function deliveries(req, res) {
  const { page, pageSize } = req.query;
  const { rows, total } = await service.listDeliveries(req.params.id, { page, pageSize });
  res.json({ data: rows, meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } });
}

async function redeliver(req, res) {
  res.json({ data: await service.redeliver(req.params.id, audit.contextFrom(req)) });
}

module.exports = { list, create, update, remove, deliveries, redeliver };
