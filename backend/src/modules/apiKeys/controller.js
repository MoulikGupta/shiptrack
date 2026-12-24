const service = require('./service');
const audit = require('../audit/service');

async function list(req, res) {
  res.json({ data: await service.listKeys() });
}

async function create(req, res) {
  const key = await service.createKey(req.body, req.user, audit.contextFrom(req));
  // The only answer that ever contains the key: keep it out of every cache.
  res.set('Cache-Control', 'no-store').status(201).json({ data: key });
}

async function revoke(req, res) {
  await service.revokeKey(req.params.id, audit.contextFrom(req));
  res.status(204).end();
}

module.exports = { list, create, revoke };
