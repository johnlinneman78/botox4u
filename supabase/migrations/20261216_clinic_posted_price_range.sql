-- Clinic-posted price range support (Dec 16, 2026)
--
-- STATUS: NOT APPLIED. No SQL execution path was available from the
-- build environment (no Supabase access token, no database password,
-- no exec_sql RPC). Apply this in the Supabase SQL Editor, then move
-- any enriched_attrs values into the column with the UPDATE below and
-- switch the reads in lib/actions/providers.ts to the column.
--
-- A clinic that publishes a per-unit price RANGE (e.g. Cheeky Denver,
-- $12.60-$14.50/unit) stores the low end in clinic_posted_price_per_unit
-- as before; this column holds the top end. NULL means a single price.
-- Until this is applied, the top end lives in
-- enriched_attrs.clinic_posted_price_max_per_unit (same pattern as
-- enriched_attrs.price_per_unit_botox) and the code reads it from there.

ALTER TABLE providers
    ADD COLUMN IF NOT EXISTS clinic_posted_price_max_per_unit NUMERIC;

-- Backfill from the interim enriched_attrs storage:
UPDATE providers
SET clinic_posted_price_max_per_unit =
    (enriched_attrs ->> 'clinic_posted_price_max_per_unit')::numeric
WHERE enriched_attrs ? 'clinic_posted_price_max_per_unit';
