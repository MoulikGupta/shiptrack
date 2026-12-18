-- Hub cities (E-01). Shipments refer to hubs by name (decision D-11);
-- the service layer checks that a name exists here.

-- Up Migration
CREATE TABLE hubs (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       VARCHAR(80)  NOT NULL UNIQUE,
  state      VARCHAR(80),
  lat        NUMERIC(8,5) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng        NUMERIC(8,5) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  is_active  BOOLEAN      NOT NULL DEFAULT TRUE
);

-- Down Migration
DROP TABLE hubs;
