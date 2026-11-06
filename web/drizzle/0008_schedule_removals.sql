CREATE TABLE "schedule_removals" (
	"session_key" text PRIMARY KEY NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"removed_by" text NOT NULL,
	"removed_at" timestamp with time zone DEFAULT now() NOT NULL
);
