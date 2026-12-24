const service = require('./service');

async function track(req, res) {
  res.json({ data: await service.getPublicTracking(req.params.code) });
}

module.exports = { track };
