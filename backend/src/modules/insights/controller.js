const service = require('./service');

async function getInsights(req, res) {
  res.json({ data: await service.getInsights(req.query) });
}

module.exports = { getInsights };
