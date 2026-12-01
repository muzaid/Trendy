ALTER TABLE "videos" ADD COLUMN "sound_video_id" uuid;--> statement-breakpoint
ALTER TABLE "videos" ADD CONSTRAINT "videos_sound_video_id_videos_id_fk" FOREIGN KEY ("sound_video_id") REFERENCES "public"."videos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "videos_sound_idx" ON "videos" USING btree ("sound_video_id");