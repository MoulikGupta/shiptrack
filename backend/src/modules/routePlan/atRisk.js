// "At risk" outside the shipment detail (A-16 follow-up): the list badge and filter, the dashboard
// and the map all ask this one function, so they always agree with the detail's route.atRisk.
const config = require('../../config/env');
const repository = require('./repository');
const { describeRoute } = require('./progress');

/**
 * Open shipments whose plan predicts arrival after the ETA, latest-running first.
 * Runs the same pure rule as the detail (progress.describeRoute) over every planned open shipment.
 * Cost grows with the number of planned shipments, not with all shipments; fine at internship scale
 * (a stored flag updated on every event would be the next step if plans become common).
 * @param [now] the current time (a parameter, so tests can fix it)
 * @returns {Promise<{ id, shipmentNo, origin, destination, expectedDeliveryDate, predictedArrival, lateMinutes }[]>}
 */
async function findAtRiskShipments(now = new Date()) {
  const rows = await repository.findPlannedOpenShipments();
  const atRisk = [];
  for (const row of rows) {
    const route = describeRoute(row.stops, row, now, config.appTimezone);
    if (route.atRisk) {
      atRisk.push({
        id: row.id,
        shipmentNo: row.shipmentNo,
        origin: row.origin,
        destination: row.destination,
        expectedDeliveryDate: row.expectedDeliveryDate,
        predictedArrival: route.predictedArrival,
        lateMinutes: route.lateMinutes,
      });
    }
  }
  return atRisk.sort((a, b) => b.lateMinutes - a.lateMinutes || a.id - b.id);
}

/** @returns {Promise<Set<number>>} ids of the at-risk shipments */
async function findAtRiskIds(now) {
  return new Set((await findAtRiskShipments(now)).map((shipment) => shipment.id));
}

module.exports = { findAtRiskShipments, findAtRiskIds };
