-- Files attached to a shipment (E-04): invoices, proof of pickup. The file itself lives in storage
-- (local disk now, S3 later) under storage_key; this table holds what the app needs to list it.

-- Up Migration
CREATE TABLE shipment_documents (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shipment_id   BIGINT       NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  file_name     VARCHAR(200) NOT NULL,
  content_type  VARCHAR(100) NOT NULL,
  size_bytes    INTEGER      NOT NULL CHECK (size_bytes > 0),
  storage_key   VARCHAR(300) NOT NULL UNIQUE,
  uploaded_by   BIGINT       NOT NULL REFERENCES users(id),
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Documents tab of one shipment.
CREATE INDEX shipment_documents_shipment_idx ON shipment_documents (shipment_id);

-- Same lock as migration 005: only the table owner (the app) may see rows.
ALTER TABLE shipment_documents ENABLE ROW LEVEL SECURITY;

-- Down Migration
DROP TABLE shipment_documents;
