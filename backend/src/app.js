const express = require('express');
const helmet = require('helmet');
const pinoHttp = require('pino-http');
const logger = require('./utils/logger');
const requestId = require('./middleware/requestId');
const { createLoginLimiter } = require('./middleware/rateLimit');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');
const healthRoutes = require('./modules/health/routes');
const authRoutes = require('./modules/auth/routes');
const dashboardRoutes = require('./modules/dashboard/routes');
const userRoutes = require('./modules/users/routes');
const hubRoutes = require('./modules/hubs/routes');
const shipmentRoutes = require('./modules/shipments/routes');

// Builds the Express app WITHOUT listening, so tests can import it with Supertest.
function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(requestId);
  app.use(pinoHttp({ logger, genReqId: (req) => req.id }));
  // Security headers (IMPLEMENTATION.md §10.6). Nginx adds the page CSP in production.
  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));

  app.use('/api/health', healthRoutes);
  // Before the auth routes, so every attempt counts, even invalid ones (E-08).
  app.post('/api/auth/login', createLoginLimiter());
  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/hubs', hubRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/shipments', shipmentRoutes);

  // These two must stay last: unknown routes, then the shared error format.
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = createApp;
