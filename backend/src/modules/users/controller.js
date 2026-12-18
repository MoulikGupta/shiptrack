const service = require('./service');

async function list(req, res) {
  res.json({ data: await service.listUsers() });
}

async function create(req, res) {
  res.status(201).json({ data: await service.createUser(req.body) });
}

async function update(req, res) {
  res.json({ data: await service.updateUser(req.params.id, req.body, req.user) });
}

module.exports = { list, create, update };
