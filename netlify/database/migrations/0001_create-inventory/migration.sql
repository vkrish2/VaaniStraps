-- Inventory control for Vaani Straps.
--
-- inventory           one row per product + size, holding how many are on hand.
-- processed_sessions  one row per Stripe Checkout Session the webhook has handled,
--                     so a retried webhook never takes stock twice.
-- settings            small key/value store (low-stock threshold).

CREATE TABLE IF NOT EXISTS inventory (
  product    TEXT        NOT NULL,
  size       TEXT        NOT NULL,
  qty        INTEGER     NOT NULL DEFAULT 0 CHECK (qty >= 0),
  sort_order INTEGER     NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (product, size)
);

CREATE TABLE IF NOT EXISTS processed_sessions (
  session_id     TEXT        PRIMARY KEY,
  order_number   TEXT,
  outcome        TEXT        NOT NULL CHECK (outcome IN ('confirmed', 'rejected')),
  items          JSONB       NOT NULL,          -- [{product, size, qty}]
  short_items    JSONB,                         -- items that were out of stock (rejected orders)
  airtable_saved BOOLEAN     NOT NULL DEFAULT false,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO settings (key, value) VALUES ('low_stock_threshold', '5')
ON CONFLICT (key) DO NOTHING;

-- Every strap comes in XS/S/M/L; arm cuffs are one size. All start at 0 —
-- set real counts on the /admin page.
INSERT INTO inventory (product, size, sort_order)
SELECT p.product, s.size, p.ord * 10 + s.ord
FROM (VALUES
  ('Elegant Pearl', 1), ('Lavender Bloom', 2), ('Lilac Silver', 3), ('Simple Pearl', 4),
  ('Sunny Duo', 5), ('Triangle Beauty', 6), ('Turquoise Pop', 7), ('White Love', 8),
  ('White Pop', 9), ('Yellow Fun', 10), ('Yellow Pop', 11), ('Emerald Lagoon', 12),
  ('Evil Eye', 13), ('Kundan', 14), ('Sunrise Bliss', 15)
) AS p(product, ord)
CROSS JOIN (VALUES ('XS', 1), ('S', 2), ('M', 3), ('L', 4)) AS s(size, ord)
ON CONFLICT (product, size) DO NOTHING;

INSERT INTO inventory (product, size, sort_order) VALUES
  ('Arm Cuff - Emerald', 'One Size', 161),
  ('Arm Cuff - Gold',    'One Size', 162),
  ('Arm Cuff - White',   'One Size', 163)
ON CONFLICT (product, size) DO NOTHING;
