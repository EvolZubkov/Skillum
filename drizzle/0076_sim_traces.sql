CREATE TABLE "sim_traces" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"test_id" varchar(36) NOT NULL,
	"attempt_id" varchar(36),
	"scorm_attempt_id" varchar(36),
	"question_id" varchar(36) NOT NULL,
	"run_started_at" text NOT NULL,
	"seq" integer NOT NULL,
	"final" boolean DEFAULT false NOT NULL,
	"truncated" boolean DEFAULT false NOT NULL,
	"encoding" text NOT NULL,
	"bytes" integer NOT NULL,
	"body" "bytea" NOT NULL,
	"received_at" timestamp NOT NULL,
	CONSTRAINT "sim_traces_one_owner" CHECK (("sim_traces"."attempt_id" IS NULL) <> ("sim_traces"."scorm_attempt_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "tests" ADD COLUMN "sim_trace_retention_days" integer DEFAULT 365 NOT NULL;--> statement-breakpoint
ALTER TABLE "sim_traces" ADD CONSTRAINT "sim_traces_test_id_tests_id_fk" FOREIGN KEY ("test_id") REFERENCES "public"."tests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sim_traces" ADD CONSTRAINT "sim_traces_attempt_id_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sim_traces" ADD CONSTRAINT "sim_traces_scorm_attempt_id_scorm_attempts_id_fk" FOREIGN KEY ("scorm_attempt_id") REFERENCES "public"."scorm_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sim_traces_web_chunk_idx" ON "sim_traces" USING btree ("attempt_id","question_id","run_started_at","seq");--> statement-breakpoint
CREATE UNIQUE INDEX "sim_traces_package_chunk_idx" ON "sim_traces" USING btree ("scorm_attempt_id","question_id","run_started_at","seq");--> statement-breakpoint
CREATE INDEX "sim_traces_test_received_idx" ON "sim_traces" USING btree ("test_id","received_at");