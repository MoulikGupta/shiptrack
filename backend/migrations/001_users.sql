-- Users who sign in to ShipTrack (ARCHITECTURE.md §5.2).
-- Users are never deleted, only deactivated, because shipments and events point at them.

-- Up Migration
CREATE TABLE users (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           VARCHAR(100) NOT NULL,
  email          VARCHAR(254) NOT NULL,
  password_hash  TEXT         NOT NULL,
  role           TEXT         NOT NULL CHECK (role IN ('admin', 'operator', 'viewer')),
  is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Unique on lower(email) so "Asha@x.com" and "asha@x.com" cannot both exist.
CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email));

-- Down Migration
DROP TABLE users;
