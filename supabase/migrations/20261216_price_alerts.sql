-- "I need a price" alerts (Frey Chu playbook build, Dec 16, 2026;
-- branch va/frey-price-alerts-badges-2026-12-16).
--
-- NOT APPLIED. This file is written, never applied, from this
-- environment: there is no SQL path to Supabase from here (same blocker
-- as 20261216_clinic_posted_price_range.sql). Apply in the Supabase SQL
-- Editor before the alert signup can go live. Until then the signup API
-- route fails closed (500, "alerts unavailable") and nothing is shown
-- to visitors as working.
--
-- What this is: a visitor on a listing with no published price leaves
-- an email and gets ONE email when a patient-reported price for that
-- clinic (or that city) is in the pool. The email itself is the whole
-- record — unlike price_reports, an alert is a contact by design, and
-- it is never linked to any individual price report. The dispatch only
-- ever counts APPROVED, non-outlier reports:
--   provider alert  fires when >= 1 approved report exists for the
--                   clinic + product. The email says a price is in the
--                   pool; it never shows the price or the report.
--   city alert      fires when the city + product pool reaches 20
--                   approved reports — the site's published "Early
--                   range" threshold (see lib/price-pool-seed.ts).
--
-- Access: row-level security is ON with NO policies for anonymous or
-- authenticated visitors, so only the service-role key (server side)
-- can read or write. Same pattern as price_reports / guide_requests.

CREATE TABLE IF NOT EXISTS price_alerts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  email TEXT NOT NULL CHECK (char_length(email) <= 254),
  -- Set on a clinic alert. NULL on a city alert.
  provider_id UUID REFERENCES providers(id) ON DELETE CASCADE,
  -- City alert: required. Clinic alert: filled from the provider row so
  -- the alert still makes sense if the clinic is later removed.
  city TEXT CHECK (city IS NULL OR char_length(city) <= 100),
  state TEXT CHECK (state IS NULL OR char_length(state) <= 100),
  product TEXT NOT NULL DEFAULT 'botox'
    CHECK (product IN ('botox', 'dysport', 'daxxify', 'xeomin')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'notified', 'unsubscribed')),
  unsubscribe_token UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  notified_at TIMESTAMPTZ,
  CONSTRAINT price_alerts_target CHECK (provider_id IS NOT NULL OR city IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS price_alerts_status_idx ON price_alerts (status);
CREATE INDEX IF NOT EXISTS price_alerts_provider_idx ON price_alerts (provider_id);
CREATE INDEX IF NOT EXISTS price_alerts_city_idx ON price_alerts (city);

ALTER TABLE price_alerts ENABLE ROW LEVEL SECURITY;
