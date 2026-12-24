// Interactive API documentation (ADVANCED_TRACK A-01): Swagger UI at /api/docs, outside production only.
// docs/openapi.yaml stays the single source: it is served as-is and Swagger UI reads it in the browser,
// so no YAML parser is needed here.
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

const SPEC_PATH = path.join(__dirname, '..', '..', '..', '..', 'docs', 'openapi.yaml');

/** @returns {boolean} whether the docs can be served (not production, and the repository's docs/ exists) */
function apiDocsAvailable(nodeEnv) {
  return nodeEnv !== 'production' && fs.existsSync(SPEC_PATH);
}

function createApiDocsRoutes() {
  // A dev dependency, loaded only here: a production install (npm ci --omit=dev) does not contain it.
  const swaggerUi = require('swagger-ui-express');
  const router = express.Router();
  router.get('/openapi.yaml', (req, res) => {
    res.type('application/yaml').sendFile(SPEC_PATH);
  });
  // The same options go to both: serveFiles writes them into swagger-ui-init.js. The fixed url also
  // overrides Swagger UI's ?url= query parameter, so a crafted link cannot load another spec.
  const options = {
    customSiteTitle: 'ShipTrack API',
    swaggerOptions: { url: '/api/docs/openapi.yaml', persistAuthorization: false },
  };
  router.use('/', swaggerUi.serveFiles(null, options), swaggerUi.setup(null, options));
  return router;
}

module.exports = { apiDocsAvailable, createApiDocsRoutes, SPEC_PATH };
