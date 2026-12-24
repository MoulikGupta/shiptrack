const { z } = require('zod');
const { LIVE_EVENTS } = require('../realtime/events');

// The same change events as the live updates (A-10).
const WEBHOOK_EVENTS = Object.values(LIVE_EVENTS);

const events = z
  .array(z.enum(WEBHOOK_EVENTS, { error: `Events are ${WEBHOOK_EVENTS.join(', ')}` }), {
    error: 'Choose at least one event',
  })
  .min(1, { error: 'Choose at least one event' })
  .refine((list) => new Set(list).size === list.length, { error: 'An event is listed twice' });

const id = (label) =>
  z.coerce
    .number({ error: `${label} must be a number` })
    .int({ error: `${label} must be a whole number` })
    .positive({ error: `${label} must be a positive number` });

const createEndpoint = {
  body: z
    .object({
      // SSRF rules (https, public address) are checked in the service with addressGuard.
      url: z.string({ error: 'URL is required' }).trim().max(500, { error: 'URL must be at most 500 characters' }),
      events,
    })
    .strict(),
};

const updateEndpoint = {
  params: z.object({ id: id('Webhook id') }),
  body: z
    .object({ isActive: z.boolean({ error: 'isActive must be true or false' }).optional(), events: events.optional() })
    .strict()
    .refine((body) => Object.keys(body).length > 0, { error: 'Send isActive or events' }),
};

const endpointIdParams = { params: z.object({ id: id('Webhook id') }) };

const listDeliveries = {
  params: endpointIdParams.params,
  query: z.object({
    page: z.coerce.number().int().min(1, { error: 'Page must be 1 or more' }).default(1),
    pageSize: z.coerce.number().int().min(1).max(100, { error: 'Page size must be between 1 and 100' }).default(20),
  }),
};

const deliveryIdParams = { params: z.object({ id: id('Delivery id') }) };

module.exports = {
  WEBHOOK_EVENTS,
  createEndpoint,
  updateEndpoint,
  endpointIdParams,
  listDeliveries,
  deliveryIdParams,
};
