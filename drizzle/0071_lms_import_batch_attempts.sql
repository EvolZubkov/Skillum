CREATE TABLE "lms_import_batch_attempts" (
	"batch_id" varchar(36) NOT NULL,
	"attempt_id" varchar(36) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "lms_import_batch_attempts_pk" ON "lms_import_batch_attempts" USING btree ("batch_id","attempt_id");--> statement-breakpoint
CREATE INDEX "lms_import_batch_attempts_attempt_idx" ON "lms_import_batch_attempts" USING btree ("attempt_id");--> statement-breakpoint
-- Backfill 1: every imported passage is held by the batch its row names.
INSERT INTO "lms_import_batch_attempts" ("batch_id", "attempt_id")
SELECT a."batch_id", a."id"
FROM "scorm_attempts" a
JOIN "lms_import_batches" b ON b."id" = a."batch_id"
WHERE a."origin" = 'import'
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Backfill 2: the same file loaded again took the rows over from the earlier batch. The hash of
-- the content proves both batches carried the same passages. Different files that overlapped
-- leave no trace to restore, so there only the last batch holds the shared rows.
INSERT INTO "lms_import_batch_attempts" ("batch_id", "attempt_id")
SELECT other."id", a."id"
FROM "scorm_attempts" a
JOIN "lms_import_batches" b ON b."id" = a."batch_id"
JOIN "lms_import_batches" other
  ON other."test_id" = b."test_id" AND other."file_hash" = b."file_hash" AND other."id" <> b."id"
WHERE a."origin" = 'import'
ON CONFLICT DO NOTHING;
