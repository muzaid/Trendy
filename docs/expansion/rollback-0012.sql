-- Rollback for migration 0012_site_settings (admin-ordered business profile tabs).
-- Deploy the previous application version FIRST; it doesn't read this table, so profiles fall back to the code order.

BEGIN;
DROP TABLE IF EXISTS "site_settings";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "hash" = (SELECT "hash" FROM "drizzle"."__drizzle_migrations" ORDER BY "created_at" DESC LIMIT 1);
COMMIT;
