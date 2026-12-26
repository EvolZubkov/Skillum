-- PLAN_telemetry_fractional_percent.md. The package sends the exact percent, the column kept a whole one: 69.6 was shown
-- to the author as «70%, not passed» at a threshold of 70. integer -> double precision is lossless.
ALTER TABLE "scorm_attempts" ALTER COLUMN "result_percent" SET DATA TYPE double precision;--> statement-breakpoint
-- Past passages: the percent is restored from the stored points, the same formula the package computes it with. Only
-- where the stored number IS the rounding of that value; an adaptive passage takes its percent from elsewhere, and the
-- points of an import are the LMS score. The verdict is not touched.
UPDATE "scorm_attempts" SET "result_percent" = "total_points" / "max_points" * 100
WHERE "origin" = 'telemetry'
  AND "finished_at" IS NOT NULL
  AND "max_points" > 0
  AND coalesce(jsonb_typeof("achieved_levels_json"), 'null') = 'null'
  AND abs("total_points" / nullif("max_points", 0) * 100 - "result_percent") <= 0.5 + 1e-9;
