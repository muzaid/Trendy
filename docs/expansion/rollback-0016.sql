-- Rollback for migration 0016_share_visits (visits arriving through shared links).
-- Deploy the previous application version FIRST; it ignores this table.

BEGIN;
DROP TABLE IF EXISTS "share_visits";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "hash" = (SELECT "hash" FROM "drizzle"."__drizzle_migrations" ORDER BY "created_at" DESC LIMIT 1);
COMMIT;
