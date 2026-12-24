const service = require('./service');

async function list(req, res) {
  res.json(await service.listEntries(req.query));
}

module.exports = { list };
