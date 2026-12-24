const service = require('./service');
const audit = require('../audit/service');

async function importShipments(req, res) {
  if (req.query.dryRun === 'true') {
    res.json({ data: await service.checkFile(req.file) });
    return;
  }
  const methodPath = `${req.method} ${req.baseUrl}${req.path}`;
  const { data, replayed } = await service.importFile(
    req.file,
    req.user,
    { key: req.idempotencyKey, methodPath },
    audit.contextFrom(req),
  );
  if (replayed) res.set('Idempotency-Replayed', 'true');
  res.status(201).json({ data });
}

module.exports = { importShipments };
