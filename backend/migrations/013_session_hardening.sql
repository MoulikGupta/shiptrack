-- Session hardening (ADVANCED_TRACK A-11): rotating refresh tokens and account lockout.

-- Up Migration
-- Lockout: 5 failed sign-ins in a row lock the account for 15 minutes.
ALTER TABLE users
  ADD COLUMN failed_logins INTEGER NOT NULL DEFAULT 0 CHECK (failed_logins >= 0),
  ADD COLUMN locked_until TIMESTAMPTZ;

-- One row per refresh token. Only a SHA-256 hash is stored: a database leak gives no usable token.
-- Each refresh revokes the used row and points replaced_by at its successor, so the chain of one
-- sign-in ("family") can be followed when an old token is used again (theft) and revoked as a whole.
CREATE TABLE refresh_tokens (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   CHAR(64)    NOT NULL UNIQUE,
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ,
  replaced_by  BIGINT      REFERENCES refresh_tokens(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- "Sign out my other sessions" and clean-up look up a user's tokens.
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);

-- Same lock as migration 005: only the table owner (the app) may see rows.
ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;

-- Down Migration
DROP TABLE refresh_tokens;
ALTER TABLE users DROP COLUMN locked_until, DROP COLUMN failed_logins;
