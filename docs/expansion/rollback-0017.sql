-- Rollback for migration 0017_account_type (personal and business accounts).
-- Deploy the previous application version FIRST; it ignores this column.

BEGIN;
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_account_type_chk";
ALTER TABLE "users" DROP COLUMN IF EXISTS "account_type";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "hash" = (SELECT "hash" FROM "drizzle"."__drizzle_migrations" ORDER BY "created_at" DESC LIMIT 1);
COMMIT;
