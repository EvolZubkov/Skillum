-- PLAN_assignment_count_and_media_usages.md. The index of picture usages has no cascade, and deletions used to leave
-- rows behind (the published versions and content pages of a deleted test, everything of tests deleted with a folder).
-- Such a row holds its file for ever: DELETE /api/media/:id answers 409. Only rows whose OWNER is gone are removed.
DELETE FROM "media_usages" u WHERE u."entity_type" = 'question'
  AND NOT EXISTS (SELECT 1 FROM "questions" o WHERE o."id" = u."entity_id");--> statement-breakpoint
DELETE FROM "media_usages" u WHERE u."entity_type" = 'content_page'
  AND NOT EXISTS (SELECT 1 FROM "content_pages" o WHERE o."id"::text = u."entity_id");--> statement-breakpoint
DELETE FROM "media_usages" u WHERE u."entity_type" = 'topic_feedback'
  AND NOT EXISTS (SELECT 1 FROM "topics" o WHERE o."id" = u."entity_id");--> statement-breakpoint
DELETE FROM "media_usages" u WHERE u."entity_type" = 'snapshot'
  AND NOT EXISTS (SELECT 1 FROM "test_snapshots" o WHERE o."id" = u."entity_id");--> statement-breakpoint
-- These four kinds are keyed by the test itself.
DELETE FROM "media_usages" u WHERE u."entity_type" IN ('test_design', 'test_feedback', 'scale_feedback', 'variable_feedback')
  AND NOT EXISTS (SELECT 1 FROM "tests" o WHERE o."id" = u."entity_id");
