CREATE TABLE "job_preferences" (
	"user_id" text NOT NULL,
	"company_key" text NOT NULL,
	"job_key" text NOT NULL,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_preferences_user_id_company_key_pk" PRIMARY KEY("user_id","company_key")
);
--> statement-breakpoint
ALTER TABLE "job_preferences" ADD CONSTRAINT "job_preferences_job_key_jobs_job_key_fk" FOREIGN KEY ("job_key") REFERENCES "public"."jobs"("job_key") ON DELETE cascade ON UPDATE no action;