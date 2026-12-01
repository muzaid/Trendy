-- Rollback for migration 0011_x5_commerce_live (Expansion X5).
-- Deploy the pre-X5 application version FIRST and export what you need:
--
--   pg_dump --data-only -t ad_clicks -t ad_conversions -t live_pin_events -t live_captions -t live_product_taps \
--           "$DATABASE_URL" > x5-data-backup.sql
--
-- Campaigns created with the builder keep running as plain Ads v1 campaigns (their goal, budget, countries and age stay);
-- "conversions" campaigns should be paused first because the pre-X5 app doesn't know that objective.
-- Live events keep their products and the first pin.

BEGIN;
UPDATE "ad_campaigns" SET "status" = 'paused' WHERE "objective" = 'conversions' AND "status" = 'active';
DROP TABLE IF EXISTS "live_product_taps";
DROP TABLE IF EXISTS "live_captions";
DROP TABLE IF EXISTS "live_pin_events";
DROP TABLE IF EXISTS "ad_conversions";
DROP TABLE IF EXISTS "ad_clicks";
DROP INDEX IF EXISTS "ad_campaigns_request_uq";
ALTER TABLE "ad_campaigns" DROP CONSTRAINT IF EXISTS "ad_campaigns_product_id_products_id_fk", DROP CONSTRAINT IF EXISTS "ad_campaigns_competition_id_competitions_id_fk";
ALTER TABLE "ad_campaigns" DROP COLUMN IF EXISTS "format", DROP COLUMN IF EXISTS "cta", DROP COLUMN IF EXISTS "product_id", DROP COLUMN IF EXISTS "competition_id",
  DROP COLUMN IF EXISTS "interests", DROP COLUMN IF EXISTS "schedule", DROP COLUMN IF EXISTS "attribution_days", DROP COLUMN IF EXISTS "estimate",
  DROP COLUMN IF EXISTS "launch_confirmed_at", DROP COLUMN IF EXISTS "client_request_id", DROP COLUMN IF EXISTS "conversions", DROP COLUMN IF EXISTS "conversion_value_minor";
ALTER TABLE "ad_daily" DROP COLUMN IF EXISTS "conversions", DROP COLUMN IF EXISTS "conversion_value_minor";
ALTER TABLE "live_events" DROP COLUMN IF EXISTS "broadcast_type", DROP COLUMN IF EXISTS "pinned_product_ids", DROP COLUMN IF EXISTS "disclosures", DROP COLUMN IF EXISTS "replay_enabled";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "hash" = (SELECT "hash" FROM "drizzle"."__drizzle_migrations" ORDER BY "created_at" DESC LIMIT 1);
COMMIT;
