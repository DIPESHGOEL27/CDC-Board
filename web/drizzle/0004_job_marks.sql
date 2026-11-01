CREATE TABLE "job_marks" (
	"user_id" text NOT NULL,
	"job_key" text NOT NULL,
	"mark" text NOT NULL,
	"marked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_marks_user_id_job_key_pk" PRIMARY KEY("user_id","job_key")
);
--> statement-breakpoint
ALTER TABLE "job_marks" ADD CONSTRAINT "job_marks_job_key_jobs_job_key_fk" FOREIGN KEY ("job_key") REFERENCES "public"."jobs"("job_key") ON DELETE cascade ON UPDATE no action;