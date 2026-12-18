-- Shipments (F-03..F-06). status and current_location are copies of the
-- latest event, kept in sync by the service layer (ARCHITECTURE.md §5.2 invariant 1).

-- Up Migration
-- A sequence gives readable numbers (SHP-1001, SHP-1002, ...) that never repeat,
-- even when two shipments are created at the same moment.
CREATE SEQUENCE shipment_no_seq START 1001;

CREATE TABLE shipments (
  id                     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shipment_no            VARCHAR(20)   NOT NULL UNIQUE DEFAULT ('SHP-' || nextval('shipment_no_seq')),
  origin                 VARCHAR(80)   NOT NULL,
  destination            VARCHAR(80)   NOT NULL,
  consignee              VARCHAR(120)  NOT NULL,
  weight_kg              NUMERIC(10,2) NOT NULL CHECK (weight_kg > 0),
  status                 TEXT          NOT NULL DEFAULT 'created'
                         CHECK (status IN ('created', 'in_transit', 'out_for_delivery', 'delivered', 'delayed')),
  current_location       VARCHAR(80)   NOT NULL,
  expected_delivery_date DATE,
  created_by             BIGINT        NOT NULL REFERENCES users(id),
  created_at             TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CHECK (origin <> destination)
);

-- Indexes for the list page filters and sort (brief: "index on status and created_at").
CREATE INDEX shipments_status_idx           ON shipments (status);
CREATE INDEX shipments_created_at_idx       ON shipments (created_at DESC);
CREATE INDEX shipments_status_created_idx   ON shipments (status, created_at DESC);
-- Partial index: the map only needs shipments that are still moving.
CREATE INDEX shipments_current_location_idx ON shipments (current_location) WHERE status <> 'delivered';

-- Down Migration
DROP TABLE shipments;
DROP SEQUENCE shipment_no_seq;
