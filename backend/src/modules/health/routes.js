const express = require('express');

const router = express.Router();

// Liveness check used by Docker and the load balancer (IMPLEMENTATION.md F-09).
// The database check ("db": "up"/"down", 503 when down) is added in Phase 2,
// when PostgreSQL exists. Never expose versions, env or stack traces here.
router.get('/', (req, res) => {
  res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()) });
});

module.exports = router;
