// Planned routes (ADVANCED_TRACK A-16): text and form helpers shared by the route components.
import { formatDateTime, formatHours } from '../../utils/format';

export const MAX_STOPS = 12; // same limit as the API
const MINUTES_PER_HOUR = 60;
const DEFAULT_TRANSIT_DAYS = 2;
const DAY_MS = 24 * 60 * 60 * 1000;
const DELIVERY_HOUR = 18; // a plan's suggested arrival on the ETA day: 6 pm local time

/** "5 h late", "3 h early" or "on schedule" (under an hour either way counts as on schedule) */
export function lateText(lateMinutes) {
  if (Math.abs(lateMinutes) < MINUTES_PER_HOUR) return 'on schedule';
  const hours = formatHours(Math.round(Math.abs(lateMinutes) / MINUTES_PER_HOUR));
  return lateMinutes > 0 ? `${hours} late` : `${hours} early`;
}

/** "Stop 2 of 4: Jaipur · Predicted arrival 23 Dec 2026, 2:00 pm · 5 h late" (mockup line under the bars) */
export function routeProgressText(route, delivered) {
  const total = route.stops.length;
  if (delivered) {
    return `All ${total} stops done · Arrived ${formatDateTime(route.predictedArrival)} · ${lateText(route.lateMinutes)}`;
  }
  const current = route.stops[route.currentStop];
  const where = current ? `Stop ${route.currentStop + 1} of ${total}: ${current.hub}` : `Not at stop 1 of ${total} yet`;
  return `${where} · Predicted arrival ${formatDateTime(route.predictedArrival)} · ${lateText(route.lateMinutes)}`;
}

const pad = (number) => String(number).padStart(2, '0');

/** ISO timestamp -> value for <input type="datetime-local"> in the browser's timezone */
export function toLocalInputValue(iso) {
  const date = new Date(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** <input type="datetime-local"> value (local time) -> ISO timestamp with its offset, as the API wants */
export function fromLocalInputValue(value) {
  return new Date(value).toISOString();
}

/** Form rows for the editor: the saved plan, or a direct origin -> destination plan to start from. */
export function initialStops(shipment) {
  if (shipment.route) {
    return shipment.route.stops.map((stop) => ({ hub: stop.hub, time: toLocalInputValue(stop.plannedArrival) }));
  }
  const start = new Date(shipment.createdAt);
  let end = new Date(start.getTime() + DEFAULT_TRANSIT_DAYS * DAY_MS);
  if (shipment.expectedDeliveryDate) {
    const [year, month, day] = shipment.expectedDeliveryDate.split('-').map(Number);
    const onEtaDay = new Date(year, month - 1, day, DELIVERY_HOUR);
    if (onEtaDay > start) end = onEtaDay;
  }
  return [
    { hub: shipment.origin, time: toLocalInputValue(start.toISOString()) },
    { hub: shipment.destination, time: toLocalInputValue(end.toISOString()) },
  ];
}

/** A new stop before the destination, planned halfway between its neighbours (the user adjusts it). */
export function insertStopBeforeLast(stops) {
  const last = stops.length - 1;
  const before = new Date(stops[last - 1].time).getTime();
  const after = new Date(stops[last].time).getTime();
  const middle = Number.isNaN(before + after) ? '' : toLocalInputValue(new Date((before + after) / 2).toISOString());
  return [...stops.slice(0, last), { hub: '', time: middle }, stops[last]];
}

/**
 * Same rules as the API (the server checks again): a hub on every stop, no hub twice, each time after
 * the one before. Keys match the API's error fields, e.g. "stops.1.hub".
 * @returns {Record<string, string>}
 */
export function validateStops(stops) {
  const errors = {};
  const seen = new Set();
  stops.forEach((stop, index) => {
    if (!stop.hub) errors[`stops.${index}.hub`] = 'Choose a hub';
    else if (seen.has(stop.hub)) errors[`stops.${index}.hub`] = `${stop.hub} is already on the route`;
    seen.add(stop.hub);
    if (!stop.time) errors[`stops.${index}.plannedArrival`] = 'Enter the planned arrival';
    else if (index > 0 && stops[index - 1].time && new Date(stop.time) <= new Date(stops[index - 1].time)) {
      errors[`stops.${index}.plannedArrival`] = 'Must be after the stop before';
    }
  });
  return errors;
}
