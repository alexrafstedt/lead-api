-- Lead database schema
-- Unified table for all lead types

CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- Identity
  name TEXT NOT NULL,
  first_name TEXT,
  last_name TEXT,
  -- Contact
  phone TEXT,
  phone_digits TEXT,
  email TEXT,
  website TEXT,
  -- Business
  business_name TEXT,
  category TEXT NOT NULL,       -- e.g. "Roofing contractor", "Real estate agent"
  industry TEXT NOT NULL,       -- e.g. "contractors", "realtors", "swedish_businesses"
  -- Location
  address TEXT,
  city TEXT,
  state TEXT,
  country TEXT DEFAULT 'US',
  -- Metadata
  rating REAL,
  reviews INTEGER,
  employees TEXT,
  revenue TEXT,
  -- Source tracking
  source TEXT,                  -- e.g. "google_maps", "yellowpages", "allabolag"
  source_url TEXT,
  -- Timestamps
  scraped_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Indexes for fast querying
CREATE INDEX IF NOT EXISTS idx_leads_industry ON leads(industry);
CREATE INDEX IF NOT EXISTS idx_leads_category ON leads(category);
CREATE INDEX IF NOT EXISTS idx_leads_state ON leads(state);
CREATE INDEX IF NOT EXISTS idx_leads_city ON leads(city, state);
CREATE INDEX IF NOT EXISTS idx_leads_phone ON leads(phone_digits);
CREATE INDEX IF NOT EXISTS idx_leads_country ON leads(country);

-- API keys table
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT,
  credits_remaining INTEGER DEFAULT 1000,  -- Free tier: 1000 queries
  rate_limit_per_min INTEGER DEFAULT 60,
  tier TEXT DEFAULT 'free',                -- free, pro, enterprise
  created_at TEXT DEFAULT (datetime('now')),
  last_used_at TEXT
);

-- Usage tracking for billing
CREATE TABLE IF NOT EXISTS usage_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  api_key_id INTEGER NOT NULL,
  endpoint TEXT NOT NULL,
  query_params TEXT,
  results_count INTEGER,
  cost_cents REAL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (api_key_id) REFERENCES api_keys(id)
);

CREATE INDEX IF NOT EXISTS idx_usage_api_key ON usage_log(api_key_id, created_at);

-- Stats view
CREATE VIEW IF NOT EXISTS lead_stats AS
SELECT
  industry,
  category,
  state,
  country,
  COUNT(*) as total,
  COUNT(phone_digits) as with_phone,
  COUNT(email) as with_email,
  ROUND(AVG(rating), 2) as avg_rating
FROM leads
GROUP BY industry, category, state, country;
