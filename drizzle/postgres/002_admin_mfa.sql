CREATE TABLE admin_login_challenges (
  token_hash text PRIMARY KEY,
  expires bigint NOT NULL,
  attempts integer NOT NULL DEFAULT 0
);

CREATE TABLE admin_totp_usage (
  key_hash text PRIMARY KEY,
  last_step bigint NOT NULL
);

DELETE FROM admin_sessions;
