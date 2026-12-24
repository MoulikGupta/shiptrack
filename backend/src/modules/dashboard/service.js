const config = require('../../config/env');
const { STATUS_VALUES } = require('../shipments/statuses');
const repository = require('./repository');
const { findAtRiskShipments, findAtRiskIds } = require('../routePlan/atRisk');

// At-risk shipments listed under Needs attention; the total links to the filtered list (A-16).
const AT_RISK_LIMIT = 5;

// API keys for the totals object (ARCHITECTURE.md §6.3): in_transit -> inTransit.
const toCamelCase = (status) => status.replace(/_([a-z])/g, (_match, letter) => letter.toUpperCase());

/** Everything the dashboard shows, in one response (F-08). */
async function getSummary() {
  const [counts, deliveriesPerDay, needsAttention, recentActivity, hubLoad, atRiskShipments] = await Promise.all([
    repository.countByStatus(),
    repository.deliveriesPerDay(config.appTimezone),
    repository.delayedShipments(),
    repository.recentEvents(),
    repository.hubLoad(),
    findAtRiskShipments(),
  ]);

  const totals = { total: 0 };
  for (const status of STATUS_VALUES) {
    totals[toCamelCase(status)] = counts[status] ?? 0;
    totals.total += counts[status] ?? 0;
  }

  // totals.delayed doubles as "View all N" for the Needs attention panel. At-risk shipments are kept
  // apart from needsAttention (delayed only), which the notification bell also reads.
  const atRisk = { total: atRiskShipments.length, items: atRiskShipments.slice(0, AT_RISK_LIMIT) };
  return { totals, deliveriesPerDay, needsAttention, atRisk, recentActivity, hubLoad };
}

/** Active shipments for the network map (E-02), each flagged when at risk (A-16). */
async function getMapShipments() {
  const [shipments, atRiskIds] = await Promise.all([repository.activeShipmentsForMap(), findAtRiskIds()]);
  return shipments.map((shipment) => ({ ...shipment, atRisk: atRiskIds.has(shipment.id) }));
}

/** Per-hub activity for the map's hub heat: events today and shipments there now. */
function getHubActivity() {
  return repository.hubActivity(config.appTimezone);
}

module.exports = { getSummary, getMapShipments, getHubActivity };
