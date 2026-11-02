CREATE TABLE "erp_applications" (
	"user_id" text NOT NULL,
	"job_key" text NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "erp_applications_user_id_job_key_pk" PRIMARY KEY("user_id","job_key")
);
--> statement-breakpoint
ALTER TABLE "erp_applications" ADD CONSTRAINT "erp_applications_job_key_jobs_job_key_fk" FOREIGN KEY ("job_key") REFERENCES "public"."jobs"("job_key") ON DELETE cascade ON UPDATE no action;