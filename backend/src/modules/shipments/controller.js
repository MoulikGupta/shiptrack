const service = require('./service');

// Controllers only translate between HTTP and the service (ARCHITECTURE.md §4.1).

async function list(req, res) {
  const { shipments, meta } = await service.listShipments(req.query);
  res.json({ data: shipments, meta });
}

async function getById(req, res) {
  const shipment = await service.getShipmentWithEvents(req.params.id);
  res.json({ data: shipment });
}

async function create(req, res) {
  const shipment = await service.createShipment(req.body, req.user);
  res.status(201).json({ data: shipment });
}

async function addEvent(req, res) {
  const result = await service.addEvent(req.params.id, req.body, req.user);
  res.status(201).json({ data: result });
}

async function update(req, res) {
  const shipment = await service.updateShipment(req.params.id, req.body);
  res.json({ data: shipment });
}

module.exports = { list, getById, create, update, addEvent };
