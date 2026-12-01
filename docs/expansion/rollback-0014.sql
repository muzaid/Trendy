-- Rollback for migration 0014_video_sounds ("Use this sound").
-- Deploy the previous application version FIRST; it ignores the column. Videos keep their own audio either way.

BEGIN;
DROP INDEX IF EXISTS "videos_sound_idx";
ALTER TABLE "videos" DROP CONSTRAINT IF EXISTS "videos_sound_video_id_videos_id_fk";
ALTER TABLE "videos" DROP COLUMN IF EXISTS "sound_video_id";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "hash" = (SELECT "hash" FROM "drizzle"."__drizzle_migrations" ORDER BY "created_at" DESC LIMIT 1);
COMMIT;
