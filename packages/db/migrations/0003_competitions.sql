CREATE TYPE "public"."assurance_status" AS ENUM('none', 'evidence_submitted', 'verified', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."competition_status" AS ENUM('draft', 'review_pending', 'scheduled', 'active', 'submission_closed', 'judging', 'finalized', 'archived', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."entry_status" AS ENUM('submitted', 'under_review', 'accepted', 'rejected', 'withdrawn');--> statement-breakpoint
CREATE TABLE "assurance_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"competition_id" uuid NOT NULL,
	"prize_id" uuid,
	"reward_id" uuid,
	"media_asset_id" uuid NOT NULL,
	"evidence_type" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "competition_awards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"competition_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"prize_id" uuid,
	"reward_id" uuid,
	"entry_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'awarded' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "competition_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"competition_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"video_id" uuid NOT NULL,
	"product_id" uuid,
	"status" "entry_status" DEFAULT 'submitted' NOT NULL,
	"rules_version" integer NOT NULL,
	"eligibility_snapshot" jsonb NOT NULL,
	"public_consent" boolean DEFAULT false NOT NULL,
	"rejection_reason" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"metric_snapshot" jsonb,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"withdrawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "competition_prizes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"competition_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"rank" integer,
	"award_name" text,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"prize_type" text NOT NULL,
	"value_minor" integer NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"fulfillment_method" text NOT NULL,
	"delivery_days" integer NOT NULL,
	"claim_window_days" integer DEFAULT 14 NOT NULL,
	"ships_to" text[],
	"tax_responsibility" text NOT NULL,
	"restrictions" text DEFAULT '' NOT NULL,
	"risk_tier" text DEFAULT 'low' NOT NULL,
	"assurance_status" "assurance_status" DEFAULT 'none' NOT NULL,
	"assurance_note" text,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "competition_products" (
	"competition_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	CONSTRAINT "competition_products_competition_id_product_id_pk" PRIMARY KEY("competition_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "competition_results" (
	"competition_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"rank" integer NOT NULL,
	"score" text NOT NULL,
	"prize_id" uuid,
	"rules_version" integer NOT NULL,
	"method" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"finalized_by" uuid NOT NULL,
	"finalized_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "competition_results_competition_id_entry_id_pk" PRIMARY KEY("competition_id","entry_id")
);
--> statement-breakpoint
CREATE TABLE "competition_rule_versions" (
	"competition_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"official_rules" text[] NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "competition_rule_versions_competition_id_version_pk" PRIMARY KEY("competition_id","version")
);
--> statement-breakpoint
CREATE TABLE "competition_scores" (
	"entry_id" uuid NOT NULL,
	"judge_user_id" uuid NOT NULL,
	"scores" jsonb NOT NULL,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "competition_scores_entry_id_judge_user_id_pk" PRIMARY KEY("entry_id","judge_user_id")
);
--> statement-breakpoint
CREATE TABLE "competitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"title" text NOT NULL,
	"tagline" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"format" text NOT NULL,
	"cover_asset_id" uuid,
	"status" "competition_status" DEFAULT 'draft' NOT NULL,
	"start_at" timestamp with time zone,
	"end_at" timestamp with time zone,
	"results_by" timestamp with time zone,
	"currency" text NOT NULL,
	"judging_method" text NOT NULL,
	"engagement_metric" text,
	"rubric" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"eligibility" jsonb NOT NULL,
	"entry_rules" jsonb NOT NULL,
	"rules_version" integer DEFAULT 0 NOT NULL,
	"liability_minor" integer DEFAULT 0 NOT NULL,
	"risk_tier" text DEFAULT 'low' NOT NULL,
	"review_note" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"finalized_at" timestamp with time zone,
	"finalized_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"draw_seed_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "participant_rewards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"competition_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"reward_type" text NOT NULL,
	"completion_criteria" text NOT NULL,
	"unit_value_minor" integer NOT NULL,
	"cap" integer NOT NULL,
	"inventory_committed" integer NOT NULL,
	"fulfillment_method" text NOT NULL,
	"delivery_days" integer NOT NULL,
	"redeem_within_days" integer NOT NULL,
	"terms" text DEFAULT '' NOT NULL,
	"risk_tier" text DEFAULT 'low' NOT NULL,
	"assurance_status" "assurance_status" DEFAULT 'none' NOT NULL,
	"assurance_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "participant_rewards_competition_id_unique" UNIQUE("competition_id")
);
--> statement-breakpoint
ALTER TABLE "assurance_evidence" ADD CONSTRAINT "assurance_evidence_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assurance_evidence" ADD CONSTRAINT "assurance_evidence_prize_id_competition_prizes_id_fk" FOREIGN KEY ("prize_id") REFERENCES "public"."competition_prizes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assurance_evidence" ADD CONSTRAINT "assurance_evidence_reward_id_participant_rewards_id_fk" FOREIGN KEY ("reward_id") REFERENCES "public"."participant_rewards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assurance_evidence" ADD CONSTRAINT "assurance_evidence_media_asset_id_media_assets_id_fk" FOREIGN KEY ("media_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assurance_evidence" ADD CONSTRAINT "assurance_evidence_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_awards" ADD CONSTRAINT "competition_awards_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_awards" ADD CONSTRAINT "competition_awards_prize_id_competition_prizes_id_fk" FOREIGN KEY ("prize_id") REFERENCES "public"."competition_prizes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_awards" ADD CONSTRAINT "competition_awards_reward_id_participant_rewards_id_fk" FOREIGN KEY ("reward_id") REFERENCES "public"."participant_rewards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_awards" ADD CONSTRAINT "competition_awards_entry_id_competition_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."competition_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_awards" ADD CONSTRAINT "competition_awards_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_entries" ADD CONSTRAINT "competition_entries_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_entries" ADD CONSTRAINT "competition_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_entries" ADD CONSTRAINT "competition_entries_video_id_videos_id_fk" FOREIGN KEY ("video_id") REFERENCES "public"."videos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_entries" ADD CONSTRAINT "competition_entries_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_entries" ADD CONSTRAINT "competition_entries_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_prizes" ADD CONSTRAINT "competition_prizes_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_products" ADD CONSTRAINT "competition_products_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_products" ADD CONSTRAINT "competition_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_results" ADD CONSTRAINT "competition_results_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_results" ADD CONSTRAINT "competition_results_entry_id_competition_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."competition_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_results" ADD CONSTRAINT "competition_results_prize_id_competition_prizes_id_fk" FOREIGN KEY ("prize_id") REFERENCES "public"."competition_prizes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_results" ADD CONSTRAINT "competition_results_finalized_by_users_id_fk" FOREIGN KEY ("finalized_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_rule_versions" ADD CONSTRAINT "competition_rule_versions_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_rule_versions" ADD CONSTRAINT "competition_rule_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_scores" ADD CONSTRAINT "competition_scores_entry_id_competition_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."competition_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_scores" ADD CONSTRAINT "competition_scores_judge_user_id_users_id_fk" FOREIGN KEY ("judge_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitions" ADD CONSTRAINT "competitions_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitions" ADD CONSTRAINT "competitions_cover_asset_id_media_assets_id_fk" FOREIGN KEY ("cover_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitions" ADD CONSTRAINT "competitions_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitions" ADD CONSTRAINT "competitions_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitions" ADD CONSTRAINT "competitions_finalized_by_users_id_fk" FOREIGN KEY ("finalized_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participant_rewards" ADD CONSTRAINT "participant_rewards_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assurance_evidence_comp_idx" ON "assurance_evidence" USING btree ("competition_id");--> statement-breakpoint
CREATE UNIQUE INDEX "competition_awards_prize_user_uq" ON "competition_awards" USING btree ("competition_id","user_id","kind");--> statement-breakpoint
CREATE INDEX "competition_awards_user_idx" ON "competition_awards" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "competition_entries_video_uq" ON "competition_entries" USING btree ("competition_id","video_id");--> statement-breakpoint
CREATE INDEX "competition_entries_user_idx" ON "competition_entries" USING btree ("competition_id","user_id");--> statement-breakpoint
CREATE INDEX "competition_entries_status_idx" ON "competition_entries" USING btree ("competition_id","status");--> statement-breakpoint
CREATE INDEX "competition_prizes_comp_idx" ON "competition_prizes" USING btree ("competition_id");--> statement-breakpoint
CREATE UNIQUE INDEX "competition_results_rank_uq" ON "competition_results" USING btree ("competition_id","rank");--> statement-breakpoint
CREATE INDEX "competitions_business_idx" ON "competitions" USING btree ("business_id","status");--> statement-breakpoint
CREATE INDEX "competitions_status_idx" ON "competitions" USING btree ("status","end_at");