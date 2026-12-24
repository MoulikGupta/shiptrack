const { z } = require('zod');
const { SCOPE_VALUES } = require('./scopes');

const createKey = {
  body: z
    .object({
      name: z
        .string({ error: 'Name is required' })
        .trim()
        .min(2, { error: 'Name must be at least 2 characters' })
        .max(80, { error: 'Name must be at most 80 characters' }),
      scopes: z
        .array(z.enum(SCOPE_VALUES, { error: `Scopes are ${SCOPE_VALUES.join(' and ')}` }), {
          error: 'Choose at least one scope',
        })
        .min(1, { error: 'Choose at least one scope' })
        .refine((scopes) => new Set(scopes).size === scopes.length, { error: 'A scope is listed twice' }),
    })
    .strict(),
};

const keyIdParams = {
  params: z.object({
    id: z.coerce
      .number({ error: 'API key id must be a number' })
      .int({ error: 'API key id must be a whole number' })
      .positive({ error: 'API key id must be a positive number' }),
  }),
};

module.exports = { createKey, keyIdParams };
