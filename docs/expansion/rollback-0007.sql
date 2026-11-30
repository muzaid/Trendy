-- Rollback for migration 0007_x1_foundations (Expansion X1).
-- Run ONLY if X1 must be removed. Deploy the pre-X1 application version FIRST, so nothing writes to these tables.
-- Data in these tables (support cases, verification history, ledger entries, translations) is lost: export it first.
--
--   pg_dump --data-only -t support_cases -t support_case_events -t business_verifications -t ledger_entries \
--           -t translations -t translation_reports -t feature_flags "$DATABASE_URL" > x1-data-backup.sql
--
-- The legacy businesses.verification_status column is untouched by X1's rollback: it keeps its last synced value.

BEGIN;
DROP TABLE IF EXISTS "translation_reports";
DROP TABLE IF EXISTS "translations";
DROP TABLE IF EXISTS "support_case_events";
DROP TABLE IF EXISTS "support_cases";
DROP TABLE IF EXISTS "business_verifications";
DROP TABLE IF EXISTS "ledger_entries";
DROP TABLE IF EXISTS "feature_flags";
ALTER TABLE "products" DROP COLUMN IF EXISTS "kind";
ALTER TABLE "products" DROP COLUMN IF EXISTS "duration_minutes";
ALTER TABLE "products" DROP COLUMN IF EXISTS "service_location";
ALTER TABLE "products" DROP COLUMN IF EXISTS "fulfillment_options";
ALTER TABLE "products" DROP COLUMN IF EXISTS "pickup_note";
ALTER TABLE "products" DROP COLUMN IF EXISTS "tags";
ALTER TABLE "users" DROP COLUMN IF EXISTS "time_zone";
-- Tell Drizzle the migration is no longer applied (it re-applies on the next migrate if X1 is redeployed).
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "hash" = (SELECT "hash" FROM "drizzle"."__drizzle_migrations" ORDER BY "created_at" DESC LIMIT 1);
COMMIT;
-- Note: services created in X1 become ordinary products after rollback (the kind column is gone). Archive them first if needed.
