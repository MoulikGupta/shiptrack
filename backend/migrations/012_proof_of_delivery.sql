-- Proof of delivery (ADVANCED_TRACK A-12): who received the shipment, and documents marked as proof
-- (a photo or a signature). The API requires the name on new delivered events; older events keep NULL.

-- Up Migration
ALTER TABLE shipment_events
  ADD COLUMN recipient_name VARCHAR(120),
  -- A recipient only makes sense on the delivered event.
  ADD CONSTRAINT shipment_events_recipient_only_delivered
    CHECK (recipient_name IS NULL OR status = 'delivered');

-- 'general' = any attachment (E-04); 'pod' = proof of delivery. Existing documents become 'general'.
ALTER TABLE shipment_documents
  ADD COLUMN kind TEXT NOT NULL DEFAULT 'general'
  CONSTRAINT shipment_documents_kind_check CHECK (kind IN ('general', 'pod'));

-- Down Migration
ALTER TABLE shipment_documents DROP COLUMN kind;
ALTER TABLE shipment_events DROP COLUMN recipient_name;
