-- Public tracking code (ADVANCED_TRACK A-05): a random 10-character code per shipment for the public
-- page /t/<code>. Random, not the sequential SHP number, so codes cannot be guessed one after another.
-- Alphabet: Crockford base32 (no I, L, O, U), so a code read aloud or typed is hard to get wrong.
-- 32^10 ≈ 10^15 possible codes.

-- Up Migration
-- Randomness comes from gen_random_uuid() (PostgreSQL's cryptographic generator). Bytes 6 and 7-8 of a
-- version-4 UUID contain fixed version/variant bits, so only fully random bytes are used. Each byte
-- modulo 32 is uniform (256 is a multiple of 32).
CREATE FUNCTION new_tracking_code() RETURNS CHAR(10) LANGUAGE sql VOLATILE AS $$
  SELECT string_agg(substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', get_byte(r.bytes, i.n) % 32 + 1, 1), '' ORDER BY i.n)
    FROM (SELECT uuid_send(gen_random_uuid()) AS bytes) AS r,
         unnest(ARRAY[0, 1, 2, 3, 4, 5, 9, 10, 11, 12]) AS i(n)
$$;
-- Only the app's own role (the owner) needs it.
REVOKE ALL ON FUNCTION new_tracking_code() FROM PUBLIC;

-- A volatile default is computed per row, so this also gives every existing shipment its own code.
ALTER TABLE shipments
  ADD COLUMN tracking_code CHAR(10) NOT NULL DEFAULT new_tracking_code()
  CONSTRAINT shipments_tracking_code_key UNIQUE;

-- Down Migration
ALTER TABLE shipments DROP COLUMN tracking_code;
DROP FUNCTION new_tracking_code();
