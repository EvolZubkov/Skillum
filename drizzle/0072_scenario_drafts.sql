CREATE TABLE "scenario_drafts" (
	"question_id" varchar(36) PRIMARY KEY NOT NULL,
	"scenario" jsonb,
	"revision" integer DEFAULT 0 NOT NULL,
	"saved_by" varchar(36),
	"saved_at" timestamp,
	"autosave" jsonb,
	"autosave_by" varchar(36),
	"autosave_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "scenario_drafts" ADD CONSTRAINT "scenario_drafts_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;