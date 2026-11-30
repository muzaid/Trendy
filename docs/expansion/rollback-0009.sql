-- Rollback for migration 0009_x3_discovery_creators (Expansion X3).
-- Deploy the pre-X3 application version FIRST and export what you need:
--
--   pg_dump --data-only -t creator_profiles -t sponsorship_briefs -t creator_applications -t collaborations \
--           -t collaboration_deliverables -t affiliate_offers -t affiliate_links -t affiliate_conversions \
--           -t feed_feedback "$DATABASE_URL" > x3-data-backup.sql
--
-- Creator earnings live in ledger_entries (an X1 table). They are records of what businesses owe creators under their
-- agreements; keep them unless you are certain they're no longer needed:
--   DELETE FROM ledger_entries WHERE ledger = 'creator_earnings';
-- business_postback_keys holds encrypted signing secrets; dropping it disables affiliate postbacks immediately.

BEGIN;
DROP TABLE IF EXISTS "affiliate_conversions";
DROP TABLE IF EXISTS "affiliate_links";
DROP TABLE IF EXISTS "affiliate_offers";
DROP TABLE IF EXISTS "business_postback_keys";
DROP TABLE IF EXISTS "collaboration_deliverables";
DROP TABLE IF EXISTS "collaborations";
DROP TABLE IF EXISTS "creator_applications";
DROP TABLE IF EXISTS "sponsorship_briefs";
DROP TABLE IF EXISTS "creator_profiles";
DROP TABLE IF EXISTS "feed_feedback";
ALTER TABLE "businesses" DROP COLUMN IF EXISTS "city";
-- Support cases linked to collaborations keep their history; the link simply no longer resolves.
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "hash" = (SELECT "hash" FROM "drizzle"."__drizzle_migrations" ORDER BY "created_at" DESC LIMIT 1);
COMMIT;
