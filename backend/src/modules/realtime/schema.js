// Input rules for the live update stream (A-10).
const { z } = require('zod');

const stream = {
  query: z.object({ ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/, { error: 'Invalid stream ticket' }) }).strict(),
};

module.exports = { stream };
