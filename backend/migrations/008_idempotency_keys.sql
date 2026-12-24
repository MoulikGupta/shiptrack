-- Idempotency keys (ADVANCED_TRACK A-04): a create that is sent twice (double click, browser retry
-- after a lost answer) must not create two shipments or two events. The client sends a random
-- Idempotency-Key; the first request with it stores its answer here, repeats get the same answer.

-- Up Migration
CREATE TABLE idempotency_keys (
  user_id         BIGINT       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key             VARCHAR(80)  NOT NULL,
  method_path     VARCHAR(200) NOT NULL,          -- e.g. POST /api/shipments/42/events
  request_hash    CHAR(64)     NOT NULL,          -- SHA-256 of the validated body
  response_status SMALLINT     NOT NULL,
  response_body   JSONB        NOT NULL,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
-- Clean-up of keys older than 24 hours scans by age.
CREATE INDEX idempotency_keys_created_idx ON idempotency_keys (created_at);
-- Same rule as every table (005): only the app's own role can see rows.
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;

-- Down Migration
DROP TABLE idempotency_keys;
