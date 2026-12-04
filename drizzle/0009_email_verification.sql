CREATE TABLE IF NOT EXISTS email_verifications (
  email TEXT PRIMARY KEY,
  token_hash TEXT UNIQUE,
  plan TEXT NOT NULL,
  cycle TEXT NOT NULL,
  expires INTEGER NOT NULL,
  next_attempt INTEGER
);
CREATE INDEX IF NOT EXISTS email_verification_expiry ON email_verifications(expires);
CREATE INDEX IF NOT EXISTS email_verification_delivery ON email_verifications(next_attempt) WHERE next_attempt IS NOT NULL;
