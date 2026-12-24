const { z } = require('zod');

// POST /api/shipments/import?dryRun=true|false (A-06). Without dryRun the file is only checked:
// writing must be asked for explicitly.
const importShipments = {
  query: z
    .object({
      dryRun: z.enum(['true', 'false'], { error: 'dryRun must be true or false' }).default('true'),
    })
    .strict(),
};

module.exports = { importShipments };
