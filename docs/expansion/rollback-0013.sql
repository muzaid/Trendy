-- Rollback for migration 0013_push_subscriptions (web push).
-- Deploy the previous application version FIRST; it never sends push, so stored subscriptions are simply unused.
-- Devices that subscribed keep a dead subscription until the browser drops it; nothing else depends on this table.

BEGIN;
DROP TABLE IF EXISTS "push_subscriptions";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "hash" = (SELECT "hash" FROM "drizzle"."__drizzle_migrations" ORDER BY "created_at" DESC LIMIT 1);
COMMIT;
