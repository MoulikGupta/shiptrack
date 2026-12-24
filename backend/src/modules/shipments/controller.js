const service = require('./service');
const audit = require('../audit/service');

// res.write returns false when its buffer is full (slow client); then wait for 'drain'.
// If the client goes away instead, reject so the export stops and frees its database connection.
function writeChunk(res, text) {
  if (res.write(text)) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const onDrain = () => {
      res.off('close', onClose);
      resolve();
    };
    const onClose = () => {
      res.off('drain', onDrain);
      reject(new Error('Client closed the connection during the CSV export'));
    };
    res.once('drain', onDrain);
    res.once('close', onClose);
  });
}

// Controllers only translate between HTTP and the service (ARCHITECTURE.md §4.1).

async function list(req, res) {
  const { shipments, meta } = await service.listShipments(req.query);
  res.json({ data: shipments, meta });
}

// Streams the CSV (E-05): headers first, then rows as they are read, so memory stays flat.
async function exportCsv(req, res) {
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${service.exportFileName()}"`,
  });
  try {
    await service.exportShipmentsCsv(req.query, (text) => writeChunk(res, text));
  } catch (err) {
    // A cancelled download is not a server error: nothing left to send, nobody to send it to.
    if (res.destroyed) {
      return;
    }
    throw err;
  }
  res.end();
}

async function getById(req, res) {
  const shipment = await service.getShipmentWithEvents(req.params.id);
  res.json({ data: shipment });
}

// What identifies a request for the Idempotency-Key (A-04): method and path, e.g. POST /api/shipments/42/events
function idempotencyOf(req) {
  return { key: req.idempotencyKey, methodPath: `${req.method} ${req.baseUrl}${req.path}` };
}

// A repeated request gets the stored answer; the header tells the client it was not run again.
function sendCreated(res, { data, replayed }) {
  if (replayed) res.set('Idempotency-Replayed', 'true');
  res.status(201).json({ data });
}

async function create(req, res) {
  sendCreated(res, await service.createShipment(req.body, req.user, idempotencyOf(req), audit.contextFrom(req)));
}

async function addEvent(req, res) {
  sendCreated(
    res,
    await service.addEvent(req.params.id, req.body, req.user, idempotencyOf(req), audit.contextFrom(req)),
  );
}

async function update(req, res) {
  const shipment = await service.updateShipment(req.params.id, req.body, req.user, audit.contextFrom(req));
  res.json({ data: shipment });
}

module.exports = { list, exportCsv, getById, create, update, addEvent };
