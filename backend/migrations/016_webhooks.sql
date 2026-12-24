-- Outbound webhooks with a transactional outbox (ADVANCED_TRACK A-14).
-- A business change inserts outbox rows in its own transaction, so a webhook is sent if and only if
-- the change was committed. A worker in the API process delivers them, retrying with back-off.

-- Up Migration
CREATE TABLE webhook_endpoints (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  url         VARCHAR(500) NOT NULL CHECK (url LIKE 'https://%'),
  -- Kept readable: it signs every delivery (HMAC). Shown to the admin once, when created.
  secret      VARCHAR(100) NOT NULL,
  events      TEXT[]       NOT NULL CHECK (cardinality(events) > 0),
  is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
  created_by  BIGINT       NOT NULL REFERENCES users(id),
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- One row per (event, endpoint): each endpoint succeeds, retries and gives up on its own.
-- The row id is the delivery id the receiver sees (X-ShipTrack-Delivery-Id), the same on every retry.
CREATE TABLE outbox (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  endpoint_id      BIGINT      NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  event_type       VARCHAR(50) NOT NULL,
  payload          JSONB       NOT NULL,
  status           TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'dead')),
  attempts         INTEGER     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error       TEXT,
  delivered_at     TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- The worker's query: due pending rows, oldest first.
CREATE INDEX outbox_due_idx ON outbox (next_attempt_at) WHERE status = 'pending';
-- The admin's deliveries list per endpoint, newest first.
CREATE INDEX outbox_endpoint_idx ON outbox (endpoint_id, created_at DESC);

-- Every HTTP attempt, for the admin to see what the receiver answered.
CREATE TABLE webhook_deliveries (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  outbox_id    BIGINT      NOT NULL REFERENCES outbox(id) ON DELETE CASCADE,
  attempt      INTEGER     NOT NULL CHECK (attempt >= 1),
  status_code  INTEGER,                -- null when no HTTP answer (timeout, refused address, TLS error)
  error        TEXT,                   -- null on success
  duration_ms  INTEGER     NOT NULL CHECK (duration_ms >= 0),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX webhook_deliveries_outbox_idx ON webhook_deliveries (outbox_id);

-- Same lock as migration 005: only the table owner (the app) may see rows.
ALTER TABLE webhook_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;

-- Down Migration
DROP TABLE webhook_deliveries;
DROP TABLE outbox;
DROP TABLE webhook_endpoints;
