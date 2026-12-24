-- Partner API keys (ADVANCED_TRACK A-15): a carrier's system reads shipments and posts tracking events
-- with a key instead of a person's sign-in. The key is shown once; only its SHA-256 hash is stored.

-- Up Migration
CREATE TABLE api_keys (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name         VARCHAR(80) NOT NULL,                 -- e.g. "BlueDart integration"
  prefix       CHAR(8)     NOT NULL UNIQUE,          -- the visible part of stk_<prefix>_<secret>, for lookup and display
  key_hash     CHAR(64)    NOT NULL UNIQUE,          -- SHA-256 hex of the whole key
  scopes       TEXT[]      NOT NULL
               CHECK (cardinality(scopes) > 0 AND scopes <@ ARRAY['shipments:read', 'events:write']::TEXT[]),
  created_by   BIGINT      NOT NULL REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ                            -- keys are revoked, never deleted (history points at them)
);

-- Same lock as migration 005: only the table owner (the app) may see rows.
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;

-- Which key made a change. created_by / actor_id stay the key's creator, so existing
-- foreign keys and reports keep working; these columns add "via which key".
-- ON DELETE SET NULL like audit_logs.actor_id: the app never deletes keys (it revokes them), and a
-- removed key must not take history with it.
ALTER TABLE shipment_events ADD COLUMN api_key_id BIGINT REFERENCES api_keys(id) ON DELETE SET NULL;
ALTER TABLE audit_logs ADD COLUMN api_key_id BIGINT REFERENCES api_keys(id) ON DELETE SET NULL;

-- Down Migration
ALTER TABLE audit_logs DROP COLUMN api_key_id;
ALTER TABLE shipment_events DROP COLUMN api_key_id;
DROP TABLE api_keys;
