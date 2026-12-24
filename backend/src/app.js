const express = require('express');
const helmet = require('helmet');
const pinoHttp = require('pino-http');
const logger = require('./utils/logger');
const requestId = require('./middleware/requestId');
const checkOrigin = require('./middleware/checkOrigin');
const { createLoginLimiter } = require('./middleware/rateLimit');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');
const healthRoutes = require('./modules/health/routes');
const authRoutes = require('./modules/auth/routes');
const dashboardRoutes = require('./modules/dashboard/routes');
const userRoutes = require('./modules/users/routes');
const auditRoutes = require('./modules/audit/routes');
const createTrackingRoutes = require('./modules/tracking/routes');
const insightsRoutes = require('./modules/insights/routes');
const hubRoutes = require('./modules/hubs/routes');
const shipmentRoutes = require('./modules/shipments/routes');
const documentRoutes = require('./modules/documents/routes');
const realtimeRoutes = require('./modules/realtime/routes');
const apiKeyRoutes = require('./modules/apiKeys/routes');
const createPartnerRoutes = require('./modules/partner/routes');
const webhookRoutes = require('./modules/webhooks/routes');
const config = require('./config/env');
const { apiDocsAvailable, createApiDocsRoutes } = require('./modules/apiDocs/routes');
const { measureRequests } = require('./modules/metrics/middleware');
const { createMetricsRoutes } = require('./modules/metrics/routes');

// Builds the Express app WITHOUT listening, so tests can import it with Supertest.
function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(requestId);
  // Times every request (A-08); first, so the time includes everything after it.
  app.use(measureRequests);
  app.use(pinoHttp({ logger, genReqId: (req) => req.id }));
  // Security headers (IMPLEMENTATION.md §10.6). Nginx adds the page CSP in production.
  app.use(helmet());
  // CSRF guard before any body is read (A-11).
  app.use(checkOrigin);
  app.use(express.json({ limit: '100kb' }));

  // Prometheus scrape endpoint (A-08): outside /api, answered only for local/private addresses.
  app.use('/metrics', createMetricsRoutes());
  app.use('/api/health', healthRoutes);
  // Swagger UI for developers (A-01); never in production.
  if (apiDocsAvailable(config.nodeEnv)) {
    app.use('/api/docs', createApiDocsRoutes());
  }
  // Before the auth routes, so every attempt counts, even invalid ones (E-08).
  app.post('/api/auth/login', createLoginLimiter());
  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/insights', insightsRoutes);
  app.use('/api/hubs', hubRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/audit-logs', auditRoutes);
  // No sign-in: the public tracking page (A-05).
  app.use('/api/public', createTrackingRoutes());
  app.use('/api/shipments', shipmentRoutes);
  app.use('/api/documents', documentRoutes);
  // Live updates (A-10): POST /ticket, then GET /?ticket=… as a text/event-stream.
  app.use('/api/stream', realtimeRoutes);
  // A-15: admins manage keys (signed in); partners call /api/partner with X-API-Key.
  app.use('/api/api-keys', apiKeyRoutes);
  app.use('/api/partner', createPartnerRoutes());
  app.use('/api/webhooks', webhookRoutes); // A-14, admin

  // These two must stay last: unknown routes, then the shared error format.
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = createApp;
