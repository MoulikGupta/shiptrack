// The one place shipment status values are defined, so no status string is repeated elsewhere.
// Order = lifecycle order, used for sorting by status (IMPLEMENTATION.md F-03).
const STATUS = Object.freeze({
  CREATED: 'created',
  IN_TRANSIT: 'in_transit',
  OUT_FOR_DELIVERY: 'out_for_delivery',
  DELIVERED: 'delivered',
  DELAYED: 'delayed',
});

const STATUS_VALUES = Object.freeze(Object.values(STATUS));

// Position of each status in the lifecycle: { created: 0, in_transit: 1, ... }
const STATUS_ORDER = Object.freeze(Object.fromEntries(STATUS_VALUES.map((status, index) => [status, index])));

// Human-readable names, used in error messages (same labels as the UI, ARCHITECTURE.md §6.1).
const STATUS_LABELS = Object.freeze({
  [STATUS.CREATED]: 'Created',
  [STATUS.IN_TRANSIT]: 'In transit',
  [STATUS.OUT_FOR_DELIVERY]: 'Out for delivery',
  [STATUS.DELIVERED]: 'Delivered',
  [STATUS.DELAYED]: 'Delayed',
});

// Statuses a user may choose for a new event; "created" is set only by the system (F-07).
const EVENT_STATUS_VALUES = Object.freeze(STATUS_VALUES.filter((status) => status !== STATUS.CREATED));

module.exports = { STATUS, STATUS_VALUES, STATUS_ORDER, STATUS_LABELS, EVENT_STATUS_VALUES };
