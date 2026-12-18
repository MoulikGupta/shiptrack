-- Tracking events (F-05, F-07). Append-only: the app never updates or deletes a row.

-- Up Migration
CREATE TABLE shipment_events (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shipment_id  BIGINT       NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  status       TEXT         NOT NULL
               CHECK (status IN ('created', 'in_transit', 'out_for_delivery', 'delivered', 'delayed')),
  location     VARCHAR(80)  NOT NULL,
  remarks      VARCHAR(500),
  event_time   TIMESTAMPTZ  NOT NULL,
  created_by   BIGINT       NOT NULL REFERENCES users(id),
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Timeline of one shipment (brief: "index on shipment_id and event_time").
CREATE INDEX shipment_events_shipment_time_idx  ON shipment_events (shipment_id, event_time DESC);
-- Dashboard "delivered per day" chart.
CREATE INDEX shipment_events_delivered_time_idx ON shipment_events (event_time) WHERE status = 'delivered';
-- Recent activity feed.
CREATE INDEX shipment_events_recent_idx         ON shipment_events (event_time DESC);

-- Down Migration
DROP TABLE shipment_events;
