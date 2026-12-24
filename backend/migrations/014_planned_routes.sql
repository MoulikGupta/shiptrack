-- Planned routes (ADVANCED_TRACK A-16): the hubs a shipment should pass, in order, with planned times.
-- The plan always starts at the origin and ends at the destination (checked by the API, which knows
-- the shipment). Progress and the predicted arrival are calculated from the events, never stored.

-- Up Migration
CREATE TABLE shipment_stops (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shipment_id     BIGINT      NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  seq             SMALLINT    NOT NULL CHECK (seq >= 1),
  hub             VARCHAR(80) NOT NULL,
  planned_arrival TIMESTAMPTZ NOT NULL,
  UNIQUE (shipment_id, seq)
);
-- The UNIQUE index (shipment_id, seq) also serves "all stops of one shipment in order".

-- Same lock as migration 005: only the table owner (the app) may see rows.
ALTER TABLE shipment_stops ENABLE ROW LEVEL SECURITY;

-- Down Migration
DROP TABLE shipment_stops;
