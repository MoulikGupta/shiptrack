-- Lock the tables against Supabase's built-in API roles (decision D-18, Supabase as a plain database).
-- Supabase gives its public REST API roles `anon` and `authenticated` full rights on every new table in
-- `public`, so with its Data API switched on, anyone holding the project's public key could read
-- password hashes or delete shipments. ShipTrack never uses that API: the Express app is the only client.
--
-- Two locks:
-- 1. Row-level security on every table, with no policies: any role other than the table owner sees no
--    rows and can change none. The app connects as the owner (local: shiptrack, Supabase: postgres),
--    and an owner is not subject to RLS, so the app works exactly as before.
-- 2. Remove the API roles' table and sequence rights, also for tables created later. These roles only
--    exist on Supabase, so locally this part does nothing.

-- Up Migration
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE hubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE shipment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE pgmigrations ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  api_role TEXT;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', api_role);
      -- Future tables made by this migration user do not get the rights back.
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', api_role);
    END IF;
  END LOOP;
END $$;

-- Down Migration
-- Only RLS is switched off again. The API roles' rights are deliberately NOT given back: they were
-- Supabase defaults, not something ShipTrack needs, and restoring them would reopen the hole.
ALTER TABLE pgmigrations DISABLE ROW LEVEL SECURITY;
ALTER TABLE shipment_events DISABLE ROW LEVEL SECURITY;
ALTER TABLE shipments DISABLE ROW LEVEL SECURITY;
ALTER TABLE hubs DISABLE ROW LEVEL SECURITY;
ALTER TABLE users DISABLE ROW LEVEL SECURITY;
