const { z } = require('zod');
const { STATUS, STATUS_VALUES, EVENT_STATUS_VALUES } = require('./statuses');
const { isValidDateString } = require('../../utils/dates');

// Validation rules from IMPLEMENTATION.md F-03 (list) and F-04 (create).

const MAX_WEIGHT_KG = 100000;
const SORT_FIELDS = ['createdAt', 'shipmentNo', 'origin', 'consignee', 'weightKg', 'status', 'expectedDeliveryDate'];

const dateString = (label) =>
  z.string().refine(isValidDateString, { error: `${label} must be a valid date (YYYY-MM-DD)` });

// Weight is a JSON number (strings like "abc" or "1e3" are rejected), > 0, ≤ 100000, max 2 decimals.
const weightKg = z
  .number({ error: 'Weight must be a positive number' })
  .positive({ error: 'Weight must be a positive number' })
  .max(MAX_WEIGHT_KG, { error: `Weight must be at most ${MAX_WEIGHT_KG} kg` })
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-9, {
    error: 'Weight can have at most 2 decimal places',
  });

const hubName = (label) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, { error: `${label} is required` });

const listShipments = {
  query: z
    .object({
      q: z.string().trim().max(100, { error: 'Search text must be at most 100 characters' }).optional(),
      status: z.enum(STATUS_VALUES, { error: 'Unknown status' }).optional(),
      from: dateString('From date').optional(),
      to: dateString('To date').optional(),
      // A-16: only shipments whose planned route predicts arrival after the ETA. "false" = no filter.
      atRisk: z
        .enum(['true', 'false'], { error: 'atRisk must be true or false' })
        .transform((value) => value === 'true')
        .optional(),
      page: z.coerce.number().int().min(1, { error: 'Page must be 1 or more' }).default(1),
      pageSize: z.coerce.number().int().min(1).max(100, { error: 'Page size must be between 1 and 100' }).default(20),
      sortBy: z.enum(SORT_FIELDS, { error: 'Unknown sort field' }).default('createdAt'),
      sortDir: z.enum(['asc', 'desc'], { error: 'Sort direction must be asc or desc' }).default('desc'),
    })
    .refine((query) => !query.from || !query.to || query.from <= query.to, {
      error: 'From date must be on or before To date',
      path: ['from'],
    }),
};

const shipmentIdParams = {
  params: z.object({
    id: z.coerce
      .number({ error: 'Shipment id must be a number' })
      .int({ error: 'Shipment id must be a whole number' })
      .positive({ error: 'Shipment id must be a positive number' }),
  }),
};

const consignee = z
  .string({ error: 'Consignee is required' })
  .trim()
  .min(2, { error: 'Consignee must be at least 2 characters' })
  .max(120, { error: 'Consignee must be at most 120 characters' });

const createShipment = {
  body: z
    .object({
      origin: hubName('Origin'),
      destination: hubName('Destination'),
      consignee,
      weightKg,
      expectedDeliveryDate: dateString('Expected delivery date').optional(),
    })
    .strict()
    .refine((body) => body.origin !== body.destination, {
      error: 'Destination must differ from origin',
      path: ['destination'],
    }),
};

// F-06: same fields and rules as create, all optional, at least one. status and shipmentNo
// are not editable (unknown keys are rejected by .strict()). null clears the delivery date.
// version (A-03) is required: the shipment version the edit started from; it is not a change itself.
const updateShipment = {
  params: shipmentIdParams.params,
  body: z
    .object({
      origin: hubName('Origin').optional(),
      destination: hubName('Destination').optional(),
      consignee: consignee.optional(),
      weightKg: weightKg.optional(),
      expectedDeliveryDate: dateString('Expected delivery date').nullable().optional(),
      version: z.number({ error: 'Version is required' }).int().positive({ error: 'Version is required' }),
    })
    .strict()
    .refine((body) => Object.keys(body).some((key) => key !== 'version'), {
      error: 'Send at least one field to change',
    }),
};

const REMARKS_MAX = 500;
const DELAY_REMARKS_MIN = 3;
const RECIPIENT_MIN = 2;
const RECIPIENT_MAX = 120;

// F-07 §4. Rules that need the database (hub exists, time after the last event) are in the service.
const addEvent = {
  params: shipmentIdParams.params,
  body: z
    .object({
      status: z.enum(EVENT_STATUS_VALUES, {
        error: 'Choose a status: in transit, out for delivery, delivered or delayed',
      }),
      location: hubName('Location'),
      // Empty or blank remarks are stored as "no remarks".
      remarks: z
        .string()
        .trim()
        .max(REMARKS_MAX, { error: `Remarks must be at most ${REMARKS_MAX} characters` })
        .transform((text) => text || undefined)
        .optional(),
      eventTime: z.iso
        .datetime({ offset: true, error: 'Event time must be an ISO date-time, e.g. 2026-12-17T10:30:00Z' })
        .optional(),
      // Proof of delivery (A-12): who received it. Required for delivered, not allowed otherwise.
      recipientName: z
        .string()
        .trim()
        .min(RECIPIENT_MIN, { error: `Recipient name must be at least ${RECIPIENT_MIN} characters` })
        .max(RECIPIENT_MAX, { error: `Recipient name must be at most ${RECIPIENT_MAX} characters` })
        .optional(),
    })
    .strict()
    .refine((body) => body.status !== STATUS.DELIVERED || body.recipientName, {
      error: 'Recipient name is required for a delivery',
      path: ['recipientName'],
    })
    .refine((body) => body.status === STATUS.DELIVERED || !body.recipientName, {
      error: 'Recipient name is only for a delivered event',
      path: ['recipientName'],
    })
    .refine((body) => body.status !== STATUS.DELAYED || (body.remarks?.length ?? 0) >= DELAY_REMARKS_MIN, {
      error: `Remarks are required for a delay (at least ${DELAY_REMARKS_MIN} characters)`,
      path: ['remarks'],
    }),
};

module.exports = { listShipments, shipmentIdParams, createShipment, updateShipment, addEvent };
