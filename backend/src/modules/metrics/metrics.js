// Prometheus metrics (ADVANCED_TRACK A-08). One registry for the process; the metrics are created once
// when this file is first required, however many Express apps the tests create.
const client = require('prom-client');
const { pool } = require('../../db/pool');
const hub = require('../realtime/hub');

const registry = new client.Registry();
// CPU, memory, event-loop lag, garbage collection… with the usual process_ / nodejs_ names.
client.collectDefaultMetrics({ register: registry });

// Buckets in seconds, around the 500 ms p95 target (A-08).
const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration by method, route pattern and status code',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registry],
});

const httpInFlight = new client.Gauge({
  name: 'http_requests_in_flight',
  help: 'Requests being handled right now (live update streams not included)',
  registers: [registry],
});

// Read when Prometheus asks, so the numbers are always current.
const dbPool = new client.Gauge({
  name: 'db_pool_connections',
  help: 'Database pool connections by state',
  labelNames: ['state'],
  registers: [registry],
  collect() {
    this.set({ state: 'total' }, pool.totalCount);
    this.set({ state: 'idle' }, pool.idleCount);
    this.set({ state: 'waiting' }, pool.waitingCount);
  },
});

const liveStreams = new client.Gauge({
  name: 'live_streams_open',
  help: 'Open live update streams (A-10)',
  registers: [registry],
  collect() {
    this.set(hub.streamCount());
  },
});

// Business counters: counted after the change is committed, never for an idempotent replay.
const shipmentsCreated = new client.Counter({
  name: 'shipments_created_total',
  help: 'Shipments created (one by one or by CSV import)',
  labelNames: ['source'],
  registers: [registry],
});

const eventsAdded = new client.Counter({
  name: 'events_added_total',
  help: 'Tracking events added, by new status',
  labelNames: ['status'],
  registers: [registry],
});

module.exports = { registry, httpDuration, httpInFlight, dbPool, liveStreams, shipmentsCreated, eventsAdded };
