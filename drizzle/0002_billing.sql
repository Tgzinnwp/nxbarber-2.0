CREATE TABLE IF NOT EXISTS stripe_billing (
  shop TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  customer TEXT UNIQUE,
  subscription TEXT UNIQUE,
  status TEXT,
  checkout TEXT,
  checkout_key TEXT,
  checkout_started INTEGER
);
