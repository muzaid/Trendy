-- Rollback for migration 0010_x4_competitions_community (Expansion X4).
-- Deploy the pre-X4 application version FIRST and export what you need:
--
--   pg_dump --data-only -t competition_votes -t competition_judges -t competition_disqualifications -t challenge_chains \
--           -t chain_links -t chain_invitations -t achievement_awards -t communities -t community_members -t community_posts \
--           "$DATABASE_URL" > x4-data-backup.sql
--
-- Competitions finalised with public_vote / hybrid / objective methods keep their results rows (competition_results),
-- but the pre-X4 app can't edit or re-run them. Cash-prize earnings live in ledger_entries (ledger creator_earnings,
-- kind competition_prize); keep them unless you are certain they're no longer needed.
-- Support cases opened for appeals keep their history; their links stay as competition links.

BEGIN;
DROP TABLE IF EXISTS "community_posts";
DROP TABLE IF EXISTS "community_members";
DROP TABLE IF EXISTS "communities";
DROP TABLE IF EXISTS "achievement_awards";
DROP TABLE IF EXISTS "chain_invitations";
DROP TABLE IF EXISTS "chain_links";
DROP TABLE IF EXISTS "challenge_chains";
DROP TABLE IF EXISTS "competition_disqualifications";
DROP TABLE IF EXISTS "competition_judges";
DROP TABLE IF EXISTS "competition_votes";
ALTER TABLE "competition_entries" DROP COLUMN IF EXISTS "claimed_value", DROP COLUMN IF EXISTS "evidence_note", DROP COLUMN IF EXISTS "objective_status",
  DROP COLUMN IF EXISTS "verified_value", DROP COLUMN IF EXISTS "verification_note", DROP COLUMN IF EXISTS "verified_by", DROP COLUMN IF EXISTS "verified_at";
ALTER TABLE "competitions" DROP COLUMN IF EXISTS "judging_config", DROP COLUMN IF EXISTS "votes_reviewed_at", DROP COLUMN IF EXISTS "votes_reviewed_by", DROP COLUMN IF EXISTS "votes_review_note";
ALTER TABLE "user_profiles" DROP COLUMN IF EXISTS "chain_invites";
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "hash" = (SELECT "hash" FROM "drizzle"."__drizzle_migrations" ORDER BY "created_at" DESC LIMIT 1);
COMMIT;
