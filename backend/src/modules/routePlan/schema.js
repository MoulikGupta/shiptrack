const { z } = require('zod');
const { shipmentIdParams } = require('../shipments/schema');

// A-16. Rules that need the shipment or the hub list (first = origin, last = destination, known hubs)
// are checked in the service.
const MIN_STOPS = 2;
const MAX_STOPS = 12;

const stop = z
  .object({
    hub: z
      .string({ error: 'Hub is required' })
      .trim()
      .min(1, { error: 'Hub is required' })
      .max(80, { error: 'Hub must be at most 80 characters' }),
    plannedArrival: z.iso.datetime({
      offset: true,
      error: 'Planned arrival must be an ISO date-time, e.g. 2026-12-22T10:30:00+05:30',
    }),
  })
  .strict();

const savePlan = {
  params: shipmentIdParams.params,
  body: z
    .object({
      stops: z
        .array(stop, { error: 'Stops must be a list' })
        .min(MIN_STOPS, { error: `A route needs at least ${MIN_STOPS} stops: origin and destination` })
        .max(MAX_STOPS, { error: `A route can have at most ${MAX_STOPS} stops` }),
    })
    .strict()
    .superRefine(({ stops }, ctx) => {
      const seen = new Set();
      stops.forEach((item, index) => {
        // A hub twice would make "which visit is this event?" ambiguous.
        if (seen.has(item.hub)) {
          ctx.addIssue({
            code: 'custom',
            path: ['stops', index, 'hub'],
            message: `${item.hub} is already on the route`,
          });
        }
        seen.add(item.hub);
        if (index > 0 && new Date(item.plannedArrival) <= new Date(stops[index - 1].plannedArrival)) {
          ctx.addIssue({
            code: 'custom',
            path: ['stops', index, 'plannedArrival'],
            message: 'Each stop must be planned after the one before it',
          });
        }
      });
    }),
};

module.exports = { savePlan, MAX_STOPS };
