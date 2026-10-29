CREATE TABLE "contributor_state" (
	"user_id" text PRIMARY KEY NOT NULL,
	"last_checkin_at" timestamp with time zone,
	"jobs_last_hash" text,
	"jobs_last_upload_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "deadline_alerts_sent" (
	"job_key" text NOT NULL,
	"threshold_hours" integer NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deadline_alerts_sent_job_key_threshold_hours_pk" PRIMARY KEY("job_key","threshold_hours")
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"ref_key" text NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_details" (
	"job_key" text PRIMARY KEY NOT NULL,
	"form_type" text DEFAULT '' NOT NULL,
	"designation" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"contributor_id" text NOT NULL,
	"content_hash" text NOT NULL,
	"upload_id" bigint
);
--> statement-breakpoint
CREATE TABLE "job_sightings" (
	"job_key" text NOT NULL,
	"user_id" text NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_sightings_job_key_user_id_pk" PRIMARY KEY("job_key","user_id")
);
--> statement-breakpoint
CREATE TABLE "job_stars" (
	"user_id" text NOT NULL,
	"job_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_stars_user_id_job_key_pk" PRIMARY KEY("user_id","job_key")
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"job_key" text PRIMARY KEY NOT NULL,
	"year" text NOT NULL,
	"com_id" text NOT NULL,
	"jnf_id" text NOT NULL,
	"company" text NOT NULL,
	"profile" text DEFAULT '' NOT NULL,
	"ctc" double precision,
	"currency" text DEFAULT '' NOT NULL,
	"has_company_details" boolean DEFAULT false NOT NULL,
	"has_ppt" boolean DEFAULT false NOT NULL,
	"has_jd" boolean DEFAULT false NOT NULL,
	"resume_start" timestamp with time zone,
	"resume_end" timestamp with time zone,
	"interview_date" text DEFAULT '' NOT NULL,
	"contract" text DEFAULT '' NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"first_contributor_id" text NOT NULL,
	"upload_id" bigint,
	"sightings" integer DEFAULT 0 NOT NULL,
	"verified" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notices" (
	"notice_key" text PRIMARY KEY NOT NULL,
	"notice_id" text NOT NULL,
	"year" text DEFAULT '' NOT NULL,
	"type" text DEFAULT '' NOT NULL,
	"category" text DEFAULT '' NOT NULL,
	"company" text DEFAULT '' NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"raw_date_time" text NOT NULL,
	"notice_at" timestamp with time zone,
	"has_attachments" boolean DEFAULT false NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"first_contributor_id" text NOT NULL,
	"upload_id" bigint,
	"verified" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"kind" text NOT NULL,
	"prefs" jsonb DEFAULT '{"types":["notice.new","job.new","job.window_changed","deadline"],"jobsScope":"eligible","noticeTypes":[],"companyContains":"","minCtcLpa":null}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_success_at" timestamp with time zone,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"hour_window_start" timestamp with time zone,
	"hour_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "push_subscriptions_endpoint_unique" UNIQUE("endpoint")
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "rate_limits_key_window_start_pk" PRIMARY KEY("key","window_start")
);
--> statement-breakpoint
CREATE TABLE "sync_state" (
	"kind" text PRIMARY KEY NOT NULL,
	"last_success_at" timestamp with time zone,
	"content_hash" text,
	"lease_id" text,
	"lease_holder" text,
	"lease_expires_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "uploads" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"sha256" text NOT NULL,
	"bytes" integer DEFAULT 0 NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"result" text NOT NULL,
	"reason" text,
	"counts" jsonb DEFAULT '{"new":0,"updated":0}'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job_details" ADD CONSTRAINT "job_details_job_key_jobs_job_key_fk" FOREIGN KEY ("job_key") REFERENCES "public"."jobs"("job_key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_sightings" ADD CONSTRAINT "job_sightings_job_key_jobs_job_key_fk" FOREIGN KEY ("job_key") REFERENCES "public"."jobs"("job_key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_stars" ADD CONSTRAINT "job_stars_job_key_jobs_job_key_fk" FOREIGN KEY ("job_key") REFERENCES "public"."jobs"("job_key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_created_at_idx" ON "events" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "job_sightings_user_idx" ON "job_sightings" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "jobs_resume_end_idx" ON "jobs" USING btree ("resume_end" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "notices_notice_at_idx" ON "notices" USING btree ("notice_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "uploads_received_at_idx" ON "uploads" USING btree ("received_at" DESC NULLS LAST);