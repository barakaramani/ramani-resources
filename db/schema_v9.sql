-- Ramani leads, version 9: the importer profile.
-- Ten things a BDM needs to know about an importer, filled from tools, forms, one tap questions, SMS answers and calls.
-- Run once, after schema_v8.sql: npx wrangler d1 execute ramani-leads --remote --file=schema_v9.sql

ALTER TABLE people ADD COLUMN goods TEXT;             -- main product category key: cosm, parts, elec, textile ...
ALTER TABLE people ADD COLUMN origin TEXT;            -- where they buy from: China, India, UAE ...
ALTER TABLE people ADD COLUMN order_value_usd INTEGER;-- a typical order, in USD
ALTER TABLE people ADD COLUMN frequency TEXT;         -- how often they import: monthly, quarterly, twice_a_year, yearly, first_order
ALTER TABLE people ADD COLUMN next_order TEXT;        -- this_month, 1_3_months, later, not_sure, or a date YYYY-MM-DD
ALTER TABLE people ADD COLUMN city TEXT;              -- where the business is
ALTER TABLE people ADD COLUMN business TEXT;          -- business name
ALTER TABLE people ADD COLUMN years_trading TEXT;     -- under_1, 1_3, 3_plus
ALTER TABLE people ADD COLUMN pay_method TEXT;        -- bank, agent, mobile, platform, cash
ALTER TABLE people ADD COLUMN clearing_agent TEXT;    -- name, or own / cargo_agent
ALTER TABLE people ADD COLUMN pain TEXT;              -- biggest challenge: cash, payment, suppliers, fx, clearing, permits, transport, selling
ALTER TABLE people ADD COLUMN profile_score INTEGER NOT NULL DEFAULT 0;  -- how many of the ten are known
ALTER TABLE people ADD COLUMN profile_updated TEXT;
ALTER TABLE people ADD COLUMN sms_consent INTEGER NOT NULL DEFAULT 0;    -- agreed to marketing SMS on a form
ALTER TABLE people ADD COLUMN sms_q_field TEXT;       -- the SMS profile question we are waiting on
ALTER TABLE people ADD COLUMN sms_q_at TEXT;          -- when we last sent one (at most one a week)
ALTER TABLE people ADD COLUMN assigned_at TEXT;       -- when the owner BDM was set

-- Every profile fact with where it came from, so a BDM can trust it (the importer said it) or check it (a tool guess).
CREATE TABLE IF NOT EXISTS profile_facts (
  id         TEXT PRIMARY KEY,
  person_id  TEXT NOT NULL REFERENCES people(id),
  field      TEXT NOT NULL,
  value      TEXT NOT NULL,
  source     TEXT NOT NULL,     -- tool, form, answer, sms, call
  at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS profile_facts_by_person ON profile_facts(person_id, at);
CREATE INDEX IF NOT EXISTS profile_facts_by_field ON profile_facts(field, value);

-- Uliza questions linked to the person who asked (when we know them) and tagged with a topic.
ALTER TABLE questions ADD COLUMN person_id TEXT;
ALTER TABLE questions ADD COLUMN topic TEXT;
CREATE INDEX IF NOT EXISTS questions_by_person ON questions(person_id, asked_at);

CREATE INDEX IF NOT EXISTS people_by_owner ON people(owner_bdm, stage, mql_score);

-- People who ticked marketing consent with a phone number on any earlier form may get SMS questions.
UPDATE people SET sms_consent = 1
 WHERE phone IS NOT NULL AND opt_out = 0
   AND id IN (SELECT person_id FROM submissions WHERE data LIKE '%"marketing_consent":true%');
