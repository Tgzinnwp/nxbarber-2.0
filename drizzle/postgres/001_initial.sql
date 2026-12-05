CREATE TABLE shops (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE, plan TEXT NOT NULL, cycle TEXT NOT NULL,
  created BIGINT NOT NULL, description TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  opens INTEGER NOT NULL DEFAULT 540, closes INTEGER NOT NULL DEFAULT 1140
);
CREATE TABLE team (
  id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES shops(id), name TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT 'Barbeiro', commission INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE services (
  id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES shops(id), name TEXT NOT NULL,
  duration INTEGER NOT NULL, price INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE bookings (
  id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES shops(id),
  barber TEXT NOT NULL REFERENCES team(id), service TEXT NOT NULL REFERENCES services(id),
  name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', day TEXT NOT NULL,
  start INTEGER NOT NULL, "end" INTEGER NOT NULL, price INTEGER NOT NULL,
  commission INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'scheduled'
);
CREATE INDEX booking_availability ON bookings(shop, barber, day, status, start, "end");
CREATE TABLE ledger (
  id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES shops(id),
  title TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, day TEXT NOT NULL
);
CREATE TABLE photos (
  id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES shops(id),
  title TEXT NOT NULL, mime TEXT NOT NULL, created BIGINT NOT NULL
);

CREATE TABLE accounts (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL, password_hash TEXT NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires BIGINT NOT NULL
);
CREATE INDEX session_expiry ON sessions(expires);

CREATE TABLE stripe_billing (
  shop TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  customer TEXT UNIQUE,
  subscription TEXT UNIQUE,
  status TEXT,
  checkout TEXT,
  checkout_key TEXT,
  checkout_started BIGINT
);

CREATE TABLE shop_primary_barbers (
  shop TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  barber TEXT NOT NULL REFERENCES team(id)
);

CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY,
  expires BIGINT NOT NULL
);

CREATE TABLE shop_controls (
  shop TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('paused', 'suspended')),
  reason TEXT NOT NULL
);

CREATE TABLE admin_audit (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shop TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL,
  created BIGINT NOT NULL
);

CREATE TABLE admin_photo_cleanup (
  id TEXT PRIMARY KEY
);

CREATE TABLE shop_responsibles (
  shop TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  cpf TEXT NOT NULL
);

CREATE TABLE renewal_discounts (
  shop TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  subscription TEXT NOT NULL,
  cycle_end BIGINT NOT NULL,
  finalize_at BIGINT NOT NULL,
  coupon TEXT NOT NULL,
  percent DOUBLE PRECISION NOT NULL,
  invoice TEXT,
  applied_at BIGINT
);

CREATE INDEX booking_scheduled_phone
  ON bookings(shop, phone, day, start) WHERE status='scheduled';

-- Reservations and files awaiting physical deletion also use the gallery quota.
CREATE TABLE gallery_storage (
  id TEXT PRIMARY KEY,
  shop TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes >= 0),
  pending_since BIGINT
);

CREATE INDEX gallery_storage_shop ON gallery_storage(shop);
CREATE INDEX gallery_storage_pending ON gallery_storage(pending_since) WHERE pending_since IS NOT NULL;

CREATE TABLE email_verifications (
  email TEXT PRIMARY KEY,
  token_hash TEXT UNIQUE,
  plan TEXT NOT NULL,
  cycle TEXT NOT NULL,
  expires BIGINT NOT NULL,
  next_attempt BIGINT
);
CREATE INDEX email_verification_expiry ON email_verifications(expires);
CREATE INDEX email_verification_delivery ON email_verifications(next_attempt) WHERE next_attempt IS NOT NULL;
