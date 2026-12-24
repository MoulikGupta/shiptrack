const service = require('./service');
const audit = require('../audit/service');

async function list(req, res) {
  res.json({ data: await service.listUsers() });
}

async function create(req, res) {
  res.status(201).json({ data: await service.createUser(req.body, audit.contextFrom(req)) });
}

async function update(req, res) {
  res.json({ data: await service.updateUser(req.params.id, req.body, req.user, audit.contextFrom(req)) });
}

module.exports = { list, create, update };
