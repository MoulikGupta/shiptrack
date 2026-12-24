// SQL for the Insights page (ADVANCED_TRACK A-09). Read-only. Every query takes the period as two
// calendar dates (inclusive) in APP_TIMEZONE: [$from 00:00, $to + 1 day 00:00) in that timezone.
// The queries and their EXPLAIN plans are explained in docs/sql/insights.md.
const { query } = require('../../db/pool');
const { STATUS } = require('../shipments/statuses');

const TOP_LIMIT = 10;

// "event e happened in the period" — shared by the queries below ($1 = timezone, $2 = from, $3 = to).
const IN_PERIOD = (column) =>
  `${column} >= $2::date::timestamp AT TIME ZONE $1 AND ${column} < ($3::date + 1)::timestamp AT TIME ZONE $1`;

/**
 * Shipments delivered in the period, how many had an ETA, and how many arrived on or before it
 * (delivery date in APP_TIMEZONE ≤ expected_delivery_date).
 * @returns {Promise<{ delivered: number, withEta: number, onTime: number }>}
 */
async function onTimeCounts(timeZone, from, to) {
  const { rows } = await query(
    `SELECT count(*)::int AS delivered,
            count(*) FILTER (WHERE s.expected_delivery_date IS NOT NULL)::int AS "withEta",
            count(*) FILTER (WHERE (d.event_time AT TIME ZONE $1)::date <= s.expected_delivery_date)::int AS "onTime"
       FROM shipment_events d
       JOIN shipments s ON s.id = d.shipment_id
      WHERE d.status = $4 AND ${IN_PERIOD('d.event_time')}`,
    [timeZone, from, to, STATUS.DELIVERED],
  );
  return rows[0];
}

/**
 * Transit time per lane (origin → destination) for shipments delivered in the period: from the first
 * "in transit" event to "delivered", in hours. Median and 90th percentile; the 10 busiest lanes.
 */
async function laneTransitTimes(timeZone, from, to) {
  const { rows } = await query(
    `WITH delivered AS (
       SELECT s.id, s.origin, s.destination, d.event_time AS delivered_at
         FROM shipment_events d
         JOIN shipments s ON s.id = d.shipment_id
        WHERE d.status = $4 AND ${IN_PERIOD('d.event_time')}
     ), transit AS (
       SELECT dl.origin, dl.destination,
              extract(epoch FROM dl.delivered_at - min(e.event_time)) / 3600 AS hours
         FROM delivered dl
         JOIN shipment_events e ON e.shipment_id = dl.id AND e.status = $5
        GROUP BY dl.id, dl.origin, dl.destination, dl.delivered_at
     )
     SELECT origin, destination, count(*)::int AS shipments,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY hours)::numeric, 1)::float8 AS "medianHours",
            round(percentile_cont(0.9) WITHIN GROUP (ORDER BY hours)::numeric, 1)::float8 AS "p90Hours"
       FROM transit
      GROUP BY origin, destination
      ORDER BY shipments DESC, origin, destination
      LIMIT $6`,
    [timeZone, from, to, STATUS.DELIVERED, STATUS.IN_TRANSIT, TOP_LIMIT],
  );
  return rows;
}

/**
 * Hub dwell time: when two events of a shipment in a row are at the same hub, the time between them
 * is time spent at that hub (e.g. created → in transit at the origin; out for delivery → delivered).
 * LAG() looks at the shipment's previous event. Counted in the period of the later event.
 */
async function hubDwellTimes(timeZone, from, to) {
  const { rows } = await query(
    `WITH ordered AS (
       SELECT e.location, e.event_time,
              lag(e.event_time) OVER w AS previous_time,
              lag(e.location) OVER w AS previous_location
         FROM shipment_events e
       WINDOW w AS (PARTITION BY e.shipment_id ORDER BY e.event_time, e.id)
     ), stays AS (
       SELECT location AS hub, extract(epoch FROM event_time - previous_time) / 3600 AS hours
         FROM ordered
        WHERE previous_location = location AND ${IN_PERIOD('event_time')}
     )
     SELECT hub, count(*)::int AS stays,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY hours)::numeric, 1)::float8 AS "medianHours"
       FROM stays
      GROUP BY hub
      ORDER BY "medianHours" DESC, hub
      LIMIT $4`,
    [timeZone, from, to, TOP_LIMIT],
  );
  return rows;
}

/**
 * (Weeks are computed on plain timestamps, so the connection's own TimeZone setting never matters.)
 * Per week (Monday start, APP_TIMEZONE) of the period: shipments with any event that week ("active")
 * and how many of them reported a delay that week. generate_series gives weeks without events too.
 */
async function weeklyDelays(timeZone, from, to) {
  const { rows } = await query(
    `WITH weeks AS (
       SELECT generate_series(date_trunc('week', $2::date::timestamp), date_trunc('week', $3::date::timestamp),
                              interval '1 week')::date AS week
     ), activity AS (
       SELECT date_trunc('week', e.event_time AT TIME ZONE $1)::date AS week,
              e.shipment_id,
              bool_or(e.status = $4) AS delayed
         FROM shipment_events e
        WHERE ${IN_PERIOD('e.event_time')}
        GROUP BY 1, 2
     )
     SELECT to_char(w.week, 'YYYY-MM-DD') AS "weekStart",
            count(a.shipment_id)::int AS active,
            count(*) FILTER (WHERE a.delayed)::int AS delayed
       FROM weeks w
       LEFT JOIN activity a ON a.week = w.week
      GROUP BY w.week
      ORDER BY w.week`,
    [timeZone, from, to, STATUS.DELAYED],
  );
  return rows;
}

module.exports = { onTimeCounts, laneTransitTimes, hubDwellTimes, weeklyDelays };
