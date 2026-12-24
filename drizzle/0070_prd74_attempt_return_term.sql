ALTER TABLE "attempts" ADD COLUMN "last_activity_at" timestamp;--> statement-breakpoint
ALTER TABLE "tests" ADD COLUMN "attempt_return_term_hours" integer;