CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS shop_controls (
  shop TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('paused', 'suspended')),
  reason TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_audit (
  id INTEGER PRIMARY KEY,
  shop TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL,
  created INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_photo_cleanup (
  id TEXT PRIMARY KEY
);
