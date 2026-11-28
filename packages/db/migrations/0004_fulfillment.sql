CREATE TYPE "public"."fulfillment_status" AS ENUM('claim_pending', 'claimed', 'preparing', 'shipped', 'delivered', 'closed', 'disputed', 'expired', 'cancelled');--> statement-breakpoint
CREATE TABLE "business_fulfillment_metrics" (
	"business_id" uuid PRIMARY KEY NOT NULL,
	"due_cases" integer DEFAULT 0 NOT NULL,
	"on_time" integer DEFAULT 0 NOT NULL,
	"verified_completions" integer DEFAULT 0 NOT NULL,
	"unresolved_overdue" integer DEFAULT 0 NOT NULL,
	"open_disputes" integer DEFAULT 0 NOT NULL,
	"disputes_upheld_90d" integer DEFAULT 0 NOT NULL,
	"window_days" integer DEFAULT 180 NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "carrier_events" (
	"event_id" text PRIMARY KEY NOT NULL,
	"tracking_number" text NOT NULL,
	"status" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fulfillment_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"award_id" uuid NOT NULL,
	"competition_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"prize_id" uuid,
	"reward_id" uuid,
	"winner_user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"method" text NOT NULL,
	"delivery_days" integer NOT NULL,
	"status" "fulfillment_status" DEFAULT 'claim_pending' NOT NULL,
	"evidence_level" text,
	"claim_deadline" timestamp with time zone NOT NULL,
	"claimed_at" timestamp with time zone,
	"due_at" timestamp with time zone,
	"prepared_at" timestamp with time zone,
	"shipped_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"expired_at" timestamp with time zone,
	"carrier" text,
	"tracking_number" text,
	"provider_reference" text,
	"reminder_sent_at" timestamp with time zone,
	"overdue_since" timestamp with time zone,
	"dispute_reason" text,
	"dispute_details" text,
	"dispute_opened_at" timestamp with time zone,
	"dispute_resolution" text,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"replaces_case_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fulfillment_cases_award_id_unique" UNIQUE("award_id")
);
--> statement-breakpoint
CREATE TABLE "fulfillment_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"type" text NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" uuid,
	"from_status" text,
	"to_status" text,
	"safe_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"evidence_asset_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fulfillment_private" (
	"case_id" uuid PRIMARY KEY NOT NULL,
	"ciphertext" text,
	"key_version" integer DEFAULT 1 NOT NULL,
	"purged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"link" text,
	"dedupe_key" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prize_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"competition_id" uuid NOT NULL,
	"prize_id" uuid,
	"reward_id" uuid,
	"quantity_reserved" integer NOT NULL,
	"assurance_type" text NOT NULL,
	"assurance_status" text NOT NULL,
	"verified_by" uuid,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reward_liability_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"competition_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"prize_id" uuid,
	"reward_id" uuid,
	"reward_kind" text NOT NULL,
	"label" text NOT NULL,
	"expected_quantity" integer NOT NULL,
	"reserved_quantity" integer NOT NULL,
	"issued_quantity" integer DEFAULT 0 NOT NULL,
	"fulfilled_quantity" integer DEFAULT 0 NOT NULL,
	"expired_quantity" integer DEFAULT 0 NOT NULL,
	"unit_value_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"reconciliation_status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_issued_within_reserved" CHECK ("reward_liability_ledger"."issued_quantity" <= "reward_liability_ledger"."reserved_quantity")
);
--> statement-breakpoint
CREATE TABLE "winner_publications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"award_id" uuid NOT NULL,
	"case_id" uuid,
	"competition_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"consent" boolean DEFAULT false NOT NULL,
	"display_name_snapshot" text NOT NULL,
	"location_level" text DEFAULT 'country' NOT NULL,
	"country_code" text NOT NULL,
	"region_id" uuid,
	"media_permission" boolean DEFAULT false NOT NULL,
	"rank" integer,
	"publication_start" timestamp with time zone DEFAULT now() NOT NULL,
	"publication_end" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "winner_publications_award_id_unique" UNIQUE("award_id")
);
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "competitions_frozen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "competitions_frozen_reason" text;--> statement-breakpoint
ALTER TABLE "business_fulfillment_metrics" ADD CONSTRAINT "business_fulfillment_metrics_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfillment_cases" ADD CONSTRAINT "fulfillment_cases_award_id_competition_awards_id_fk" FOREIGN KEY ("award_id") REFERENCES "public"."competition_awards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfillment_cases" ADD CONSTRAINT "fulfillment_cases_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfillment_cases" ADD CONSTRAINT "fulfillment_cases_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfillment_cases" ADD CONSTRAINT "fulfillment_cases_prize_id_competition_prizes_id_fk" FOREIGN KEY ("prize_id") REFERENCES "public"."competition_prizes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfillment_cases" ADD CONSTRAINT "fulfillment_cases_reward_id_participant_rewards_id_fk" FOREIGN KEY ("reward_id") REFERENCES "public"."participant_rewards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfillment_cases" ADD CONSTRAINT "fulfillment_cases_winner_user_id_users_id_fk" FOREIGN KEY ("winner_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfillment_cases" ADD CONSTRAINT "fulfillment_cases_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfillment_events" ADD CONSTRAINT "fulfillment_events_case_id_fulfillment_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."fulfillment_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfillment_events" ADD CONSTRAINT "fulfillment_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfillment_events" ADD CONSTRAINT "fulfillment_events_evidence_asset_id_media_assets_id_fk" FOREIGN KEY ("evidence_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfillment_private" ADD CONSTRAINT "fulfillment_private_case_id_fulfillment_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."fulfillment_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prize_reservations" ADD CONSTRAINT "prize_reservations_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prize_reservations" ADD CONSTRAINT "prize_reservations_prize_id_competition_prizes_id_fk" FOREIGN KEY ("prize_id") REFERENCES "public"."competition_prizes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prize_reservations" ADD CONSTRAINT "prize_reservations_reward_id_participant_rewards_id_fk" FOREIGN KEY ("reward_id") REFERENCES "public"."participant_rewards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prize_reservations" ADD CONSTRAINT "prize_reservations_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reward_liability_ledger" ADD CONSTRAINT "reward_liability_ledger_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reward_liability_ledger" ADD CONSTRAINT "reward_liability_ledger_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reward_liability_ledger" ADD CONSTRAINT "reward_liability_ledger_prize_id_competition_prizes_id_fk" FOREIGN KEY ("prize_id") REFERENCES "public"."competition_prizes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reward_liability_ledger" ADD CONSTRAINT "reward_liability_ledger_reward_id_participant_rewards_id_fk" FOREIGN KEY ("reward_id") REFERENCES "public"."participant_rewards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "winner_publications" ADD CONSTRAINT "winner_publications_award_id_competition_awards_id_fk" FOREIGN KEY ("award_id") REFERENCES "public"."competition_awards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "winner_publications" ADD CONSTRAINT "winner_publications_case_id_fulfillment_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."fulfillment_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "winner_publications" ADD CONSTRAINT "winner_publications_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "winner_publications" ADD CONSTRAINT "winner_publications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "winner_publications" ADD CONSTRAINT "winner_publications_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fulfillment_business_idx" ON "fulfillment_cases" USING btree ("business_id","status");--> statement-breakpoint
CREATE INDEX "fulfillment_winner_idx" ON "fulfillment_cases" USING btree ("winner_user_id");--> statement-breakpoint
CREATE INDEX "fulfillment_tracking_idx" ON "fulfillment_cases" USING btree ("tracking_number");--> statement-breakpoint
CREATE INDEX "fulfillment_competition_idx" ON "fulfillment_cases" USING btree ("competition_id");--> statement-breakpoint
CREATE INDEX "fulfillment_events_case_idx" ON "fulfillment_events" USING btree ("case_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_dedupe_uq" ON "notifications" USING btree ("user_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "notifications_user_idx" ON "notifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prize_reservations_prize_uq" ON "prize_reservations" USING btree ("prize_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prize_reservations_reward_uq" ON "prize_reservations" USING btree ("reward_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_prize_uq" ON "reward_liability_ledger" USING btree ("prize_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_reward_uq" ON "reward_liability_ledger" USING btree ("reward_id");--> statement-breakpoint
CREATE INDEX "ledger_business_idx" ON "reward_liability_ledger" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "winner_publications_listing_idx" ON "winner_publications" USING btree ("consent","publication_start");--> statement-breakpoint
CREATE INDEX "winner_publications_country_idx" ON "winner_publications" USING btree ("country_code");