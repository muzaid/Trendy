-- Rollback for migration 0015_share_events (share sheet platform tracking).
-- Deploy the previous application version FIRST; it ignores this table. Total share counts stay on videos.

BEGIN;
DROP TABLE IF EXISTS "share_events";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "hash" = (SELECT "hash" FROM "drizzle"."__drizzle_migrations" ORDER BY "created_at" DESC LIMIT 1);
COMMIT;
