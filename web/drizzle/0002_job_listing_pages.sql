CREATE TABLE "job_listing_pages" (
	"job_key" text PRIMARY KEY NOT NULL,
	"cgpa_cutoff" text DEFAULT '' NOT NULL,
	"bond" text DEFAULT '' NOT NULL,
	"additional_criteria" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"departments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"fingerprint" text NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"contributor_id" text NOT NULL,
	"content_hash" text NOT NULL,
	"upload_id" bigint
);
--> statement-breakpoint
ALTER TABLE "job_listing_pages" ADD CONSTRAINT "job_listing_pages_job_key_jobs_job_key_fk" FOREIGN KEY ("job_key") REFERENCES "public"."jobs"("job_key") ON DELETE cascade ON UPDATE no action;