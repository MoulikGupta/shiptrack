-- Same lock as 005, for functions (found when 010 was applied to Supabase): Supabase grants its API
-- roles `anon` and `authenticated` EXECUTE on every function in `public` directly, so 010's
-- "REVOKE ... FROM PUBLIC" did not stop them calling new_tracking_code(). That function only returns a
-- random string and reads no data, but the rule (D-18) is that the API roles get no rights at all.
-- These roles only exist on Supabase, so locally this migration does nothing.

-- Up Migration
DO $$
DECLARE
  api_role TEXT;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', api_role);
      -- Functions created later by this migration user do not get the right back.
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', api_role);
    END IF;
  END LOOP;
END $$;

-- Down Migration
-- Nothing to undo: as in 005, the API roles' rights are deliberately not given back.
SELECT 1;
