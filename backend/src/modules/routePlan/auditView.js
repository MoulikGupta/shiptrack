// How a plan appears in the audit log (A-16): hub and time per stop; the position is the order.
function auditView(stops) {
  return stops.map(({ hub, plannedArrival }) => ({ hub, plannedArrival: new Date(plannedArrival).toISOString() }));
}

module.exports = { auditView };
