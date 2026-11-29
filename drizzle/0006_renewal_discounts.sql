CREATE TABLE IF NOT EXISTS renewal_discounts (
  shop TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  subscription TEXT NOT NULL,
  cycle_end INTEGER NOT NULL,
  finalize_at INTEGER NOT NULL,
  coupon TEXT NOT NULL,
  percent REAL NOT NULL,
  invoice TEXT,
  applied_at INTEGER
);
