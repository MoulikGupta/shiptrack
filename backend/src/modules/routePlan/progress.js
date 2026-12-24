// Route progress and predicted arrival (ADVANCED_TRACK A-16). Pure functions: the inputs come from the
// database, the answer is never stored, so it always matches the latest events.
const { toDateString } = require('../../utils/dates');
const { STATUS } = require('../shipments/statuses');

const MS_PER_MINUTE = 60 * 1000;

/**
 * Which planned stops the shipment has reached, and when. Events are read oldest first; an event at a
 * hub further along the plan moves the shipment there (stops in between were passed without an event).
 * An event at a hub that is not on the plan, or one already passed, changes nothing.
 * @returns {{ current: number, arrivals: (string|null)[] }} current = index of the stop reached last (-1: none)
 */
function matchEventsToStops(stops, eventsOldestFirst) {
  const arrivals = stops.map(() => null);
  let current = -1;
  for (const event of eventsOldestFirst) {
    const next = stops.findIndex((stop, index) => index > current && stop.hub === event.location);
    if (next !== -1) {
      current = next;
      arrivals[next] = event.eventTime;
    }
  }
  return { current, arrivals };
}

/**
 * How late the shipment runs against its plan, in ms (negative = early):
 * - how late it arrived at the stop it reached last, and
 * - if the next stop's planned time has already passed, at least that much (it is not there yet).
 */
function lateness(stops, current, arrivals, now) {
  let late = current >= 0 ? new Date(arrivals[current]) - new Date(stops[current].plannedArrival) : 0;
  const next = stops[current + 1];
  if (next && now > new Date(next.plannedArrival)) {
    late = Math.max(late, now - new Date(next.plannedArrival));
  }
  return late;
}

/**
 * @param stops planned stops in order: [{ seq, hub, plannedArrival }]
 * @param shipment { status, expectedDeliveryDate, events } with events newest first (as the API sends them)
 * @param now the current time (a parameter, so tests can fix it)
 * @param timeZone APP_TIMEZONE: "at risk" compares calendar days, like the ETA itself
 * @returns null without a plan; otherwise the route object of the shipment detail (ARCHITECTURE §6.3)
 */
function describeRoute(stops, { status, expectedDeliveryDate, events }, now, timeZone) {
  if (stops.length === 0) return null;
  const last = stops.length - 1;
  const eventsOldestFirst = [...events].reverse();
  let { current, arrivals } = matchEventsToStops(stops, eventsOldestFirst);
  const delivered = status === STATUS.DELIVERED;

  let predictedArrival;
  let lateMinutes;
  if (delivered) {
    // Delivered is delivered, wherever the last event was recorded.
    const deliveredEvent = eventsOldestFirst.findLast((event) => event.status === STATUS.DELIVERED);
    current = last;
    arrivals = [...arrivals];
    arrivals[last] ??= deliveredEvent?.eventTime ?? null;
    predictedArrival = arrivals[last];
    lateMinutes = predictedArrival
      ? Math.round((new Date(predictedArrival) - new Date(stops[last].plannedArrival)) / MS_PER_MINUTE)
      : 0;
  } else {
    const late = lateness(stops, current, arrivals, now);
    // The rest of the plan shifts by the same amount: remaining legs are assumed to take as long as planned.
    predictedArrival = new Date(new Date(stops[last].plannedArrival).getTime() + late).toISOString();
    lateMinutes = Math.round(late / MS_PER_MINUTE);
  }

  const atRisk =
    !delivered &&
    Boolean(expectedDeliveryDate) &&
    toDateString(new Date(predictedArrival), timeZone) > expectedDeliveryDate;

  return {
    stops: stops.map((stop, index) => ({
      seq: stop.seq,
      hub: stop.hub,
      plannedArrival: stop.plannedArrival,
      actualArrival: arrivals[index],
      reached: index <= current,
    })),
    currentStop: current,
    predictedArrival,
    lateMinutes,
    atRisk,
  };
}

module.exports = { describeRoute, matchEventsToStops };
