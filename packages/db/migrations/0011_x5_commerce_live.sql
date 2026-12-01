CREATE TABLE "ad_clicks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"click_id" text NOT NULL,
	"campaign_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"viewer_key" text NOT NULL,
	"day" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ad_conversions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"click_id" text NOT NULL,
	"order_ref" text NOT NULL,
	"event" text NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"counted_minor" integer NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "live_captions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"text" text NOT NULL,
	"status" text DEFAULT 'visible' NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "live_pin_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"price_minor" integer,
	"currency" text,
	"available" boolean NOT NULL,
	"pinned_by" uuid NOT NULL,
	"pinned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"unpinned_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "live_product_taps" (
	"event_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"viewer_key" text NOT NULL,
	"replay" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_product_taps_event_id_product_id_viewer_key_pk" PRIMARY KEY("event_id","product_id","viewer_key")
);
--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "format" text DEFAULT 'video' NOT NULL;--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "cta" text DEFAULT 'learn_more' NOT NULL;--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "product_id" uuid;--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "competition_id" uuid;--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "interests" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "schedule" jsonb;--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "attribution_days" integer DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "estimate" jsonb;--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "launch_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "client_request_id" uuid;--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "conversions" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD COLUMN "conversion_value_minor" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ad_daily" ADD COLUMN "conversions" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ad_daily" ADD COLUMN "conversion_value_minor" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "live_events" ADD COLUMN "broadcast_type" text DEFAULT 'general' NOT NULL;--> statement-breakpoint
ALTER TABLE "live_events" ADD COLUMN "pinned_product_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "live_events" ADD COLUMN "disclosures" jsonb;--> statement-breakpoint
ALTER TABLE "live_events" ADD COLUMN "replay_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- Events that existed before X5 never offered a replay choice, so they start with replays off.
UPDATE "live_events" SET "replay_enabled" = false;--> statement-breakpoint
ALTER TABLE "ad_clicks" ADD CONSTRAINT "ad_clicks_campaign_id_ad_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."ad_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_clicks" ADD CONSTRAINT "ad_clicks_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_conversions" ADD CONSTRAINT "ad_conversions_campaign_id_ad_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."ad_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_conversions" ADD CONSTRAINT "ad_conversions_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_captions" ADD CONSTRAINT "live_captions_event_id_live_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."live_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_captions" ADD CONSTRAINT "live_captions_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_pin_events" ADD CONSTRAINT "live_pin_events_event_id_live_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."live_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_pin_events" ADD CONSTRAINT "live_pin_events_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_pin_events" ADD CONSTRAINT "live_pin_events_pinned_by_users_id_fk" FOREIGN KEY ("pinned_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_product_taps" ADD CONSTRAINT "live_product_taps_event_id_live_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."live_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_product_taps" ADD CONSTRAINT "live_product_taps_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ad_clicks_click_uq" ON "ad_clicks" USING btree ("click_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ad_clicks_viewer_uq" ON "ad_clicks" USING btree ("campaign_id","viewer_key","day");--> statement-breakpoint
CREATE UNIQUE INDEX "ad_conversions_order_uq" ON "ad_conversions" USING btree ("business_id","order_ref","event");--> statement-breakpoint
CREATE INDEX "ad_conversions_campaign_idx" ON "ad_conversions" USING btree ("campaign_id","occurred_at");--> statement-breakpoint
CREATE INDEX "live_captions_event_idx" ON "live_captions" USING btree ("event_id","at");--> statement-breakpoint
CREATE INDEX "live_pin_events_event_idx" ON "live_pin_events" USING btree ("event_id","pinned_at");--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD CONSTRAINT "ad_campaigns_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_campaigns" ADD CONSTRAINT "ad_campaigns_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ad_campaigns_request_uq" ON "ad_campaigns" USING btree ("business_id","client_request_id");