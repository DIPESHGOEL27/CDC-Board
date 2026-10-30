ALTER TABLE "notices" ADD COLUMN "body" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "notices" ADD COLUMN "body_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notices" ADD COLUMN "body_contributor_id" text;--> statement-breakpoint
ALTER TABLE "notices" ADD COLUMN "body_checked_at" timestamp with time zone;