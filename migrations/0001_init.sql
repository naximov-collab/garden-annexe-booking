-- Bookings, blocks and booking requests. Money is stored in pence (integers) to avoid rounding errors.
CREATE TABLE bookings (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  ref           TEXT    NOT NULL UNIQUE,
  kind          TEXT    NOT NULL DEFAULT 'stay'      CHECK (kind IN ('stay', 'block')),
  status        TEXT    NOT NULL DEFAULT 'confirmed' CHECK (status IN ('request', 'confirmed', 'cancelled', 'declined')),
  source        TEXT    NOT NULL DEFAULT 'direct'    CHECK (source IN ('direct', 'airbnb', 'booking', 'other', 'owner')),
  guest_name    TEXT,
  email         TEXT,
  phone         TEXT,
  guests        INTEGER,
  check_in      TEXT    NOT NULL,              -- YYYY-MM-DD, first night
  check_out     TEXT    NOT NULL,              -- YYYY-MM-DD, departure day (not a night)
  gross_pence   INTEGER NOT NULL DEFAULT 0,    -- what the guest paid
  fees_pence    INTEGER NOT NULL DEFAULT 0,    -- platform, payment and cleaning costs
  deposit_status TEXT,                         -- none / saved / held / released / captured
  notes         TEXT,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  CHECK (check_out > check_in)
);
CREATE INDEX idx_bookings_dates ON bookings (check_in, check_out);
CREATE INDEX idx_bookings_status ON bookings (status);

-- Failed owner logins, for rate limiting.
CREATE TABLE login_attempts (
  ip TEXT    NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX idx_login_attempts ON login_attempts (ip, ts);
