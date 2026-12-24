const { z } = require('zod');
const { isValidDateString, addDays } = require('../../utils/dates');

const MAX_DAYS = 366;
const dateString = (label) =>
  z.string().refine(isValidDateString, { error: `${label} must be a valid date (YYYY-MM-DD)` });

// GET /api/insights?from&to (A-09). Both optional; when both are given, at most a year apart.
const getInsights = {
  query: z
    .object({ from: dateString('From date').optional(), to: dateString('To date').optional() })
    .strict()
    .refine((q) => !q.from || !q.to || q.from <= q.to, {
      error: 'From date must be on or before To date',
      path: ['from'],
    })
    .refine((q) => !q.from || !q.to || addDays(q.from, MAX_DAYS - 1) >= q.to, {
      error: `The period can be at most ${MAX_DAYS} days`,
      path: ['to'],
    }),
};

module.exports = { getInsights };
