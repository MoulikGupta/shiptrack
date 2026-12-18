const repository = require('./repository');

// Only active hubs can be chosen for shipments and shown on the map (E-01).
function listHubs() {
  return repository.listActiveHubs();
}

/** @returns {Promise<Set<string>>} the given names that are active hubs */
async function getActiveHubNames(names) {
  return new Set(await repository.findActiveHubNames(names));
}

module.exports = { listHubs, getActiveHubNames };
