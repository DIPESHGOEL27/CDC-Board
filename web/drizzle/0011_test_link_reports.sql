CREATE TABLE "test_link_reports" (
	"test_key" text NOT NULL,
	"user_id" text NOT NULL,
	"received" boolean NOT NULL,
	"reported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "test_link_reports_test_key_user_id_pk" PRIMARY KEY("test_key","user_id")
);
--> statement-breakpoint
CREATE INDEX "test_link_reports_reported_idx" ON "test_link_reports" USING btree ("reported_at");