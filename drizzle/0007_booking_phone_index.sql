CREATE INDEX IF NOT EXISTS booking_scheduled_phone
  ON bookings(shop, phone, day, start) WHERE status='scheduled';
