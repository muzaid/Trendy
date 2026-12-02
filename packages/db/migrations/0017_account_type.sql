ALTER TABLE "users" ADD COLUMN "account_type" text DEFAULT 'personal' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_account_type_chk" CHECK ("users"."account_type" in ('personal', 'business'));--> statement-breakpoint
-- People who already own a business become business accounts; team members keep personal accounts.
UPDATE "users" SET "account_type" = 'business' WHERE "id" IN (SELECT "owner_user_id" FROM "businesses" WHERE "status" <> 'closed');
