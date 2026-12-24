// SQL for webhook endpoints, the outbox and delivery attempts (A-14). Values always as $n parameters.
const { query } = require('../../db/pool');

const pool = { query };

const ENDPOINT_COLUMNS = `
  w.id::int AS id, w.url, w.events, w.is_active AS "isActive",
  json_build_object('id', u.id::int, 'name', u.name) AS "createdBy", w.created_at AS "createdAt",
  (SELECT count(*)::int FROM outbox o WHERE o.endpoint_id = w.id AND o.status = 'pending') AS "pendingCount",
  (SELECT count(*)::int FROM outbox o WHERE o.endpoint_id = w.id AND o.status = 'dead') AS "failedCount"`;

async function listEndpoints(db = pool) {
  const { rows } = await db.query(
    `SELECT ${ENDPOINT_COLUMNS} FROM webhook_endpoints w JOIN users u ON u.id = w.created_by
      ORDER BY w.created_at DESC, w.id DESC`,
  );
  return rows;
}

async function findEndpoint(id, db = pool) {
  const { rows } = await db.query(
    `SELECT ${ENDPOINT_COLUMNS} FROM webhook_endpoints w JOIN users u ON u.id = w.created_by WHERE w.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

async function insertEndpoint(client, { url, secret, events, createdBy }) {
  const { rows } = await client.query(
    `INSERT INTO webhook_endpoints (url, secret, events, created_by) VALUES ($1, $2, $3, $4) RETURNING id::int AS id`,
    [url, secret, events, createdBy],
  );
  return rows[0].id;
}

// Only these two can change; the URL and secret stay (delete and add again to change them).
async function updateEndpoint(client, id, { isActive, events }) {
  await client.query(
    `UPDATE webhook_endpoints SET is_active = COALESCE($2, is_active), events = COALESCE($3, events) WHERE id = $1`,
    [id, isActive ?? null, events ?? null],
  );
}

async function deleteEndpoint(client, id) {
  const { rowCount } = await client.query('DELETE FROM webhook_endpoints WHERE id = $1', [id]);
  return rowCount === 1;
}

/**
 * The outbox write of a business change: one row per active endpoint that wants this event type.
 * Called with the change's transaction client, so it commits or rolls back with the change.
 */
async function enqueue(client, eventType, payload) {
  await client.query(
    `INSERT INTO outbox (endpoint_id, event_type, payload)
     SELECT id, $1::text, $2::jsonb FROM webhook_endpoints WHERE is_active AND $1::text = ANY(events)`,
    [eventType, JSON.stringify(payload)],
  );
}

/**
 * Claims up to `limit` due rows and moves their next attempt forward by the lease, in one statement.
 * FOR UPDATE SKIP LOCKED: two workers (two API containers) never claim the same row; the lease keeps a
 * row from being claimed again while its request is still running.
 */
async function claimDue(limit, leaseSeconds) {
  const { rows } = await query(
    `WITH due AS (
       SELECT id FROM outbox
        WHERE status = 'pending' AND next_attempt_at <= now()
        ORDER BY next_attempt_at
        LIMIT $1
        FOR UPDATE SKIP LOCKED
     )
     UPDATE outbox o SET next_attempt_at = now() + make_interval(secs => $2)
       FROM due, webhook_endpoints w
      WHERE o.id = due.id AND w.id = o.endpoint_id
     RETURNING o.id::int AS id, o.event_type AS "eventType", o.payload, o.attempts, o.created_at AS "createdAt",
               w.url, w.secret, w.is_active AS "endpointActive"`,
    [limit, leaseSeconds],
  );
  return rows;
}

async function recordAttempt({ outboxId, attempt, statusCode, error, durationMs }) {
  await query(
    `INSERT INTO webhook_deliveries (outbox_id, attempt, status_code, error, duration_ms) VALUES ($1, $2, $3, $4, $5)`,
    [outboxId, attempt, statusCode ?? null, error ?? null, durationMs],
  );
}

async function markDelivered(id, attempts) {
  await query(
    `UPDATE outbox SET status = 'delivered', attempts = $2, delivered_at = now(), last_error = NULL WHERE id = $1`,
    [id, attempts],
  );
}

/** A failed attempt: retry after `retryInSeconds`, or give up ("dead") when that is null. */
async function markFailed(id, attempts, error, retryInSeconds) {
  await query(
    `UPDATE outbox
        SET attempts = $2, last_error = $3,
            status = CASE WHEN $4::int IS NULL THEN 'dead' ELSE 'pending' END,
            next_attempt_at = CASE WHEN $4::int IS NULL THEN next_attempt_at ELSE now() + make_interval(secs => $4::int) END
      WHERE id = $1`,
    [id, attempts, error, retryInSeconds],
  );
}

const DELIVERY_COLUMNS = `
  o.id::int AS id, o.event_type AS "eventType", o.status, o.attempts, o.last_error AS "lastError",
  o.next_attempt_at AS "nextAttemptAt", o.delivered_at AS "deliveredAt", o.created_at AS "createdAt",
  (SELECT d.status_code FROM webhook_deliveries d WHERE d.outbox_id = o.id ORDER BY d.id DESC LIMIT 1) AS "lastStatusCode"`;

async function listDeliveries(endpointId, { page, pageSize }) {
  const { rows } = await query(
    `SELECT ${DELIVERY_COLUMNS}, count(*) OVER ()::int AS total
       FROM outbox o WHERE o.endpoint_id = $1
      ORDER BY o.created_at DESC, o.id DESC
      LIMIT $2 OFFSET $3`,
    [endpointId, pageSize, (page - 1) * pageSize],
  );
  return { rows: rows.map(({ total, ...row }) => row), total: rows[0]?.total ?? 0 };
}

async function findDelivery(id, db = pool) {
  const { rows } = await db.query(
    `SELECT ${DELIVERY_COLUMNS}, o.endpoint_id::int AS "endpointId" FROM outbox o WHERE o.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/** Sends a delivered or failed row again from attempt 1; its earlier attempts stay in the log. */
async function resetForRedelivery(client, id) {
  await client.query(
    `UPDATE outbox SET status = 'pending', attempts = 0, next_attempt_at = now(), last_error = NULL, delivered_at = NULL
      WHERE id = $1`,
    [id],
  );
}

module.exports = {
  listEndpoints,
  findEndpoint,
  insertEndpoint,
  updateEndpoint,
  deleteEndpoint,
  enqueue,
  claimDue,
  recordAttempt,
  markDelivered,
  markFailed,
  listDeliveries,
  findDelivery,
  resetForRedelivery,
};
