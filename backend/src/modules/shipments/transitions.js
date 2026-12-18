// Which status may follow which (IMPLEMENTATION.md F-07 transition matrix, decision D-09).
// "created" is set only by the system when a shipment is created; "delivered" is final.
const { STATUS } = require('./statuses');

const NEXT_STATUSES = Object.freeze({
  [STATUS.CREATED]: [STATUS.IN_TRANSIT],
  [STATUS.IN_TRANSIT]: [STATUS.IN_TRANSIT, STATUS.OUT_FOR_DELIVERY, STATUS.DELAYED, STATUS.DELIVERED],
  [STATUS.OUT_FOR_DELIVERY]: [STATUS.DELAYED, STATUS.DELIVERED],
  [STATUS.DELAYED]: [STATUS.IN_TRANSIT, STATUS.OUT_FOR_DELIVERY],
  [STATUS.DELIVERED]: [],
});

function canTransition(from, to) {
  return (NEXT_STATUSES[from] ?? []).includes(to);
}

module.exports = { NEXT_STATUSES, canTransition };
