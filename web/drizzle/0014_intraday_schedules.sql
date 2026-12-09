CREATE TABLE "intraday_schedules" (
	"notice_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"seq" integer NOT NULL,
	"mode" text DEFAULT '' NOT NULL,
	"company" text NOT NULL,
	"profile" text DEFAULT '' NOT NULL,
	"reporting_room" text DEFAULT '' NOT NULL,
	"allotted_rooms" text DEFAULT '' NOT NULL,
	CONSTRAINT "intraday_schedules_notice_key_fingerprint_seq_pk" PRIMARY KEY("notice_key","fingerprint","seq")
);
--> statement-breakpoint
ALTER TABLE "intraday_schedules" ADD CONSTRAINT "intraday_schedules_notice_key_fingerprint_room_lists_notice_key_fingerprint_fk" FOREIGN KEY ("notice_key","fingerprint") REFERENCES "public"."room_lists"("notice_key","fingerprint") ON DELETE cascade ON UPDATE no action;