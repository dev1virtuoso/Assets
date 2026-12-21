-- Shopping MVP product store (SQLite, node:sqlite)
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brand TEXT NOT NULL,
  category TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 0),
  original_price INTEGER,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  origin TEXT,
  materials_json TEXT NOT NULL DEFAULT '[]',
  material_label TEXT,
  colors_json TEXT NOT NULL DEFAULT '[]',
  weight_g REAL,
  features_json TEXT NOT NULL DEFAULT '[]',
  target_users_json TEXT NOT NULL DEFAULT '[]',
  use_cases_json TEXT NOT NULL DEFAULT '[]',
  styles_json TEXT NOT NULL DEFAULT '[]',
  rating REAL NOT NULL DEFAULT 0,
  review_count INTEGER NOT NULL DEFAULT 0,
  promo TEXT,
  warranty_months INTEGER NOT NULL DEFAULT 0,
  specs_json TEXT NOT NULL DEFAULT '{}',
  description TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_products_brand ON products(brand);
CREATE INDEX IF NOT EXISTS idx_products_price ON products(price);
CREATE INDEX IF NOT EXISTS idx_products_stock ON products(stock);
CREATE INDEX IF NOT EXISTS idx_products_rating ON products(rating);

-- ── Optional first-party analytics (only after explicit, withdrawable consent) ──
CREATE TABLE IF NOT EXISTS analytics_visitors (
  visitor_id TEXT PRIMARY KEY,
  analytics_consent INTEGER NOT NULL DEFAULT 0 CHECK (analytics_consent IN (0, 1)),
  consent_updated_at TEXT,
  policy_version TEXT,
  ip_region TEXT,
  ip_region_source TEXT,
  ip_region_at TEXT,
  self_gender TEXT,
  self_age_group TEXT,
  self_country TEXT,
  first_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS analytics_consent_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  analytics INTEGER NOT NULL CHECK (analytics IN (0, 1)),
  policy_version TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_consent_log_visitor
  ON analytics_consent_log(visitor_id, created_at);

CREATE TABLE IF NOT EXISTS analytics_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  product_id TEXT,
  properties_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_visitor
  ON analytics_events(visitor_id, created_at);
CREATE INDEX IF NOT EXISTS idx_analytics_events_type_time
  ON analytics_events(event_type, created_at);
CREATE INDEX IF NOT EXISTS idx_analytics_events_product
  ON analytics_events(product_id, event_type);

CREATE TABLE IF NOT EXISTS analytics_purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'TWD',
  purchased_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_analytics_purchases_visitor
  ON analytics_purchases(visitor_id, purchased_at);
CREATE INDEX IF NOT EXISTS idx_analytics_purchases_time
  ON analytics_purchases(purchased_at);
