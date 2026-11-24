CREATE TABLE shops (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE, plan TEXT NOT NULL, cycle TEXT NOT NULL,
  created INTEGER NOT NULL, description TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  opens INTEGER NOT NULL DEFAULT 540, closes INTEGER NOT NULL DEFAULT 1140
);
--> statement-breakpoint
CREATE TABLE team (
  id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES shops(id), name TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT 'Barbeiro', commission INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE services (
  id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES shops(id), name TEXT NOT NULL,
  duration INTEGER NOT NULL, price INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE bookings (
  id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES shops(id),
  barber TEXT NOT NULL REFERENCES team(id), service TEXT NOT NULL REFERENCES services(id),
  name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', day TEXT NOT NULL,
  start INTEGER NOT NULL, end INTEGER NOT NULL, price INTEGER NOT NULL,
  commission INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'scheduled'
);
--> statement-breakpoint
CREATE INDEX booking_availability ON bookings(shop, barber, day, status, start, end);
--> statement-breakpoint
CREATE TABLE ledger (
  id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES shops(id),
  title TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, day TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE photos (
  id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES shops(id),
  title TEXT NOT NULL, mime TEXT NOT NULL, created INTEGER NOT NULL
);
