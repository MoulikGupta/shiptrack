const service = require('./service');

async function list(req, res) {
  const hubs = await service.listHubs();
  res.json({ data: hubs });
}

module.exports = { list };
