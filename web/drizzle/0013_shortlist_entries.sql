CREATE TABLE "shortlist_entries" (
	"notice_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"company" text NOT NULL,
	"role" text DEFAULT '' NOT NULL,
	"roll_no" text NOT NULL,
	CONSTRAINT "shortlist_entries_notice_key_fingerprint_company_role_roll_no_pk" PRIMARY KEY("notice_key","fingerprint","company","role","roll_no")
);
--> statement-breakpoint
ALTER TABLE "shortlist_entries" ADD CONSTRAINT "shortlist_entries_notice_key_fingerprint_room_lists_notice_key_fingerprint_fk" FOREIGN KEY ("notice_key","fingerprint") REFERENCES "public"."room_lists"("notice_key","fingerprint") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shortlist_entries_roll_no_idx" ON "shortlist_entries" USING btree ("roll_no");