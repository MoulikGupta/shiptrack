const service = require('./service');

async function summary(req, res) {
  res.json({ data: await service.getSummary() });
}

async function map(req, res) {
  res.json({ data: await service.getMapShipments() });
}

async function hubActivity(req, res) {
  res.json({ data: await service.getHubActivity() });
}

module.exports = { summary, map, hubActivity };
