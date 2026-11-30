-- Rollback for migration 0008_x2_business_tools (Expansion X2).
-- Deploy the pre-X2 application version FIRST. Export data you need to keep (bookings, CRM notes, loyalty, reviews):
--
--   pg_dump --data-only -t bookings -t business_hours -t business_closures -t crm_contacts -t crm_notes -t crm_follow_ups \
--           -t loyalty_programs -t loyalty_rewards -t loyalty_members -t loyalty_redemptions -t reviews -t business_score_snapshots \
--           "$DATABASE_URL" > x2-data-backup.sql
--
-- Loyalty points live in ledger_entries (an X1 table). Remove them only if you also drop loyalty:
--   DELETE FROM ledger_entries WHERE ledger = 'loyalty_points';

BEGIN;
DROP TABLE IF EXISTS "reviews";
DROP TABLE IF EXISTS "business_score_snapshots";
DROP TABLE IF EXISTS "loyalty_redemptions";
DROP TABLE IF EXISTS "loyalty_members";
DROP TABLE IF EXISTS "loyalty_rewards";
DROP TABLE IF EXISTS "loyalty_programs";
DROP TABLE IF EXISTS "crm_follow_ups";
DROP TABLE IF EXISTS "crm_notes";
DROP TABLE IF EXISTS "crm_contacts";
DROP TABLE IF EXISTS "bookings";
DROP TABLE IF EXISTS "business_closures";
DROP TABLE IF EXISTS "business_hours";
ALTER TABLE "products" DROP COLUMN IF EXISTS "bookable";
ALTER TABLE "products" DROP COLUMN IF EXISTS "buffer_minutes";
ALTER TABLE "products" DROP COLUMN IF EXISTS "min_notice_hours";
ALTER TABLE "products" DROP COLUMN IF EXISTS "max_advance_days";
ALTER TABLE "products" DROP COLUMN IF EXISTS "cancel_hours";
ALTER TABLE "products" DROP COLUMN IF EXISTS "auto_confirm";
ALTER TABLE "businesses" DROP COLUMN IF EXISTS "time_zone";
ALTER TABLE "businesses" DROP COLUMN IF EXISTS "passport_hidden";
-- Moderation cases about reviews refer to rows that no longer exist; close them.
UPDATE "moderation_cases" SET "status" = 'dismissed' WHERE "target_type" = 'review' AND "status" IN ('open', 'in_review');
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "hash" = (SELECT "hash" FROM "drizzle"."__drizzle_migrations" ORDER BY "created_at" DESC LIMIT 1);
COMMIT;
