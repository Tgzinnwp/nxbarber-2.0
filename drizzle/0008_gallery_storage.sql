-- Reservations and files awaiting physical deletion also use the gallery quota.
CREATE TABLE IF NOT EXISTS gallery_storage (
  id TEXT PRIMARY KEY,
  shop TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes >= 0),
  pending_since INTEGER
);

CREATE INDEX IF NOT EXISTS gallery_storage_shop ON gallery_storage(shop);
CREATE INDEX IF NOT EXISTS gallery_storage_pending ON gallery_storage(pending_since) WHERE pending_since IS NOT NULL;
