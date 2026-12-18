const config = require('../../config/env');
const { STATUS_VALUES } = require('../shipments/statuses');
const repository = require('./repository');

// API keys for the totals object (ARCHITECTURE.md §6.3): in_transit -> inTransit.
const toCamelCase = (status) => status.replace(/_([a-z])/g, (_match, letter) => letter.toUpperCase());

/** Everything the dashboard shows, in one response (F-08). */
async function getSummary() {
  const [counts, deliveriesPerDay, needsAttention, recentActivity, hubLoad] = await Promise.all([
    repository.countByStatus(),
    repository.deliveriesPerDay(config.appTimezone),
    repository.delayedShipments(),
    repository.recentEvents(),
    repository.hubLoad(),
  ]);

  const totals = { total: 0 };
  for (const status of STATUS_VALUES) {
    totals[toCamelCase(status)] = counts[status] ?? 0;
    totals.total += counts[status] ?? 0;
  }

  // totals.delayed doubles as "View all N" for the Needs attention panel.
  return { totals, deliveriesPerDay, needsAttention, recentActivity, hubLoad };
}

/** Active shipments for the network map (E-02). */
function getMapShipments() {
  return repository.activeShipmentsForMap();
}

module.exports = { getSummary, getMapShipments };
