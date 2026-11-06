CREATE TABLE "room_lists" (
	"notice_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"file_sha256" text NOT NULL,
	"row_count" integer DEFAULT 0 NOT NULL,
	"contributor_ids" text[] DEFAULT '{}' NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_lists_notice_key_fingerprint_pk" PRIMARY KEY("notice_key","fingerprint")
);
--> statement-breakpoint
CREATE TABLE "student_rolls" (
	"user_id" text PRIMARY KEY NOT NULL,
	"roll_no" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test_rooms" (
	"notice_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"roll_no" text NOT NULL,
	"room" text NOT NULL,
	CONSTRAINT "test_rooms_notice_key_fingerprint_roll_no_pk" PRIMARY KEY("notice_key","fingerprint","roll_no")
);
--> statement-breakpoint
ALTER TABLE "test_rooms" ADD CONSTRAINT "test_rooms_notice_key_fingerprint_room_lists_notice_key_fingerprint_fk" FOREIGN KEY ("notice_key","fingerprint") REFERENCES "public"."room_lists"("notice_key","fingerprint") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "room_lists_first_seen_idx" ON "room_lists" USING btree ("first_seen_at");--> statement-breakpoint
CREATE INDEX "student_rolls_roll_no_idx" ON "student_rolls" USING btree ("roll_no");--> statement-breakpoint
CREATE INDEX "test_rooms_roll_no_idx" ON "test_rooms" USING btree ("roll_no");