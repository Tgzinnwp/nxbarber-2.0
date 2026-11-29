CREATE TABLE IF NOT EXISTS shop_primary_barbers (
  shop TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  barber TEXT NOT NULL REFERENCES team(id)
);

-- The original signup inserted the titular barber before anyone else.
INSERT OR IGNORE INTO shop_primary_barbers (shop, barber)
SELECT shops.id, first_barber.id
FROM shops
JOIN team AS first_barber ON first_barber.id = (
  SELECT id FROM team WHERE shop = shops.id ORDER BY rowid LIMIT 1
)
WHERE NOT EXISTS (SELECT 1 FROM shop_primary_barbers WHERE shop = shops.id);
