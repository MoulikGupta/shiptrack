const { z } = require('zod');
const { isValidDateString } = require('../../utils/dates');
const { AUDIT_ACTION_VALUES, ENTITY_TYPE_VALUES } = require('./actions');

const dateString = (label) =>
  z.string().refine(isValidDateString, { error: `${label} must be a valid date (YYYY-MM-DD)` });
const positiveId = (label) =>
  z.coerce
    .number({ error: `${label} must be a number` })
    .int({ error: `${label} must be a whole number` })
    .positive({ error: `${label} must be a positive number` });

// GET /api/audit-logs (A-02)
const listEntries = {
  query: z
    .object({
      entityType: z.enum(ENTITY_TYPE_VALUES, { error: 'Unknown entity type' }).optional(),
      entityId: positiveId('Entity id').optional(),
      actorId: positiveId('Actor id').optional(),
      action: z.enum(AUDIT_ACTION_VALUES, { error: 'Unknown action' }).optional(),
      from: dateString('From date').optional(),
      to: dateString('To date').optional(),
      page: z.coerce.number().int().min(1, { error: 'Page must be 1 or more' }).default(1),
      pageSize: z.coerce.number().int().min(1).max(100, { error: 'Page size must be between 1 and 100' }).default(20),
    })
    .strict()
    .refine((query) => !query.from || !query.to || query.from <= query.to, {
      error: 'From date must be on or before To date',
      path: ['from'],
    }),
};

module.exports = { listEntries };
