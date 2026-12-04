-- Ramani leads, version 11: proving a phone number belongs to the visitor (SMS code), and SMS limits.
-- Run once, after schema_v10.sql: npx wrangler d1 execute ramani-leads --remote --file=schema_v11.sql

-- One pending code per phone. Only a hash of the code is kept; it expires after 10 minutes and allows 5 tries.
CREATE TABLE IF NOT EXISTS phone_codes (
  phone      TEXT PRIMARY KEY,   -- +255712345678
  code_hash  TEXT NOT NULL,
  expires_at INTEGER NOT NULL,   -- ms since 1970
  attempts   INTEGER NOT NULL DEFAULT 0,
  sent_at    INTEGER NOT NULL
);

-- When this person last proved they own their phone: a correct SMS code on the site, or an SMS reply from that number.
ALTER TABLE people ADD COLUMN phone_verified_at TEXT;

-- SMS limits (per number per day, and the site's daily SMS budget) reuse the rate_limits table from schema_v8.sql.
