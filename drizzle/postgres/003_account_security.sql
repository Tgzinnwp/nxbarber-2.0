CREATE TABLE auth_limits (
  bucket text PRIMARY KEY, attempts integer NOT NULL, expires bigint NOT NULL
);
CREATE INDEX auth_limits_expiry ON auth_limits(expires);
CREATE TABLE password_resets (
  account text PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  email text NOT NULL, token_hash text NOT NULL UNIQUE, expires bigint NOT NULL
);
ALTER TABLE photos ADD COLUMN sanitized boolean NOT NULL DEFAULT false;
CREATE TABLE pending_email_changes (
  account text PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  previous_email text NOT NULL, new_email text NOT NULL, token_hash text UNIQUE NOT NULL, expires bigint NOT NULL
);
