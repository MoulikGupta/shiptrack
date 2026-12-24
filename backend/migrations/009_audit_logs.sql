-- Audit log (ADVANCED_TRACK A-02): who changed what, and when. One row per change, written in the
-- same transaction as the change, so a rolled-back change leaves no row. Append-only: the code
-- never updates or deletes rows.

-- Up Migration
CREATE TABLE audit_logs (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- SET NULL: users are only deactivated in the app, but tests delete theirs; the entry stays.
  actor_id     BIGINT REFERENCES users(id) ON DELETE SET NULL,
  action       VARCHAR(50) NOT NULL,          -- user.create, shipment.update, event.add, ...
  entity_type  VARCHAR(30) NOT NULL,          -- user | shipment
  entity_id    BIGINT,
  before_data  JSONB,
  after_data   JSONB,                         -- redacted: never passwords, hashes or tokens
  request_id   VARCHAR(64),
  ip           INET,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity_idx ON audit_logs (entity_type, entity_id, created_at DESC);
CREATE INDEX audit_actor_idx ON audit_logs (actor_id, created_at DESC);
-- The Activity page lists everything newest first.
CREATE INDEX audit_created_idx ON audit_logs (created_at DESC);
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Down Migration
DROP TABLE audit_logs;
