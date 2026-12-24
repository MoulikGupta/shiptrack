-- Optimistic concurrency (ADVANCED_TRACK A-03): every edit and every new event adds 1 to version.
-- An edit must send the version it started from; if the shipment changed in between, the API
-- answers 409 STALE_VERSION instead of silently overwriting the other person's change.

-- Up Migration
ALTER TABLE shipments ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0);

-- Down Migration
ALTER TABLE shipments DROP COLUMN version;
