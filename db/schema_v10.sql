-- Ramani leads, version 10: getting each assigned lead into SemaCall, and telling BDMs only when there is news.
-- Run once, after schema_v9.sql: npx wrangler d1 execute ramani-leads --remote --file=schema_v10.sql

ALTER TABLE people ADD COLUMN semacall_status TEXT;      -- pushed, failed, exported (in a SemaCall import file), or empty (not yet)
ALTER TABLE people ADD COLUMN semacall_at TEXT;          -- when it was pushed or exported
ALTER TABLE people ADD COLUMN semacall_error TEXT;       -- the last push error, for Calvin
ALTER TABLE people ADD COLUMN bdm_pinged_at TEXT;        -- when the owner BDM was last told by SMS that this importer replied (at most once an hour)

CREATE INDEX IF NOT EXISTS calls_waiting_replies ON calls(channel, direction, sms_status, at);
CREATE INDEX IF NOT EXISTS people_semacall ON people(semacall_status, owner_bdm);
