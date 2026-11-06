CREATE TABLE "action_done" (
	"user_id" text NOT NULL,
	"action_key" text NOT NULL,
	"done_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "action_done_user_id_action_key_pk" PRIMARY KEY("user_id","action_key")
);
