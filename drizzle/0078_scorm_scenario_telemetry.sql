-- PLAN_sim_public_link_telemetry.md. The section of a scenario is keyed `scenario:<uuid>` (45 characters): it did not
-- fit varchar(36), and every live answer to a scenario item was refused.
ALTER TABLE "scorm_answers" ALTER COLUMN "topic_id" SET DATA TYPE varchar(64);--> statement-breakpoint
-- The total of a passage is a sum of SHARES (see 0064 for the points of an answer): 0.75 failed the integer column and
-- the passage stayed unfinished. integer -> double precision is lossless.
ALTER TABLE "scorm_attempts" ALTER COLUMN "total_points" SET DATA TYPE double precision;--> statement-breakpoint
ALTER TABLE "scorm_attempts" ALTER COLUMN "max_points" SET DATA TYPE double precision;--> statement-breakpoint
-- Live telemetry never wrote `result`, so every answer since 0029 took the column default. The correct ones are known
-- by `is_correct` and are marked the way 0029 did it; `neutral` cannot be told from «incorrect» after the fact.
UPDATE "scorm_answers" SET "result" = 'correct' WHERE "is_correct" IS TRUE AND "result" = 'incorrect';
