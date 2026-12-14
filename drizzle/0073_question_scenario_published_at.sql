-- «Сценарий в ИС», plan Э2: when the published scenario of a simulation question last changed. NULL = unknown
-- (published before this migration) or no scenario; written by the questions repository only. Additive, no backfill.
ALTER TABLE "questions" ADD COLUMN "scenario_published_at" timestamp;