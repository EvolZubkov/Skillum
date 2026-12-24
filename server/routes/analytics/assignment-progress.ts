/**
 * @module server/routes/analytics/assignment-progress
 * @description PRD-56 FR-09, FR-23: «Контроль прохождения по группам» above the passages of a test —
 * the table of assigned people by group and the people of one its row.
 *
 * Both answers obey the filter of the page. The rights are those of the other routes of the test:
 * `analytics.read` plus the scope of the test — whoever sees its passages sees their people already.
 */
import { Router, type Request, type Response } from "express";

import { logger } from "../../logger";
import { requirePermission } from "../../middleware/auth";
import { requireTestScope } from "../../middleware/test-scope";
import { readAssignmentPeople, readAssignmentProgress } from "../../services/analytics/assignment-progress";
import { readTestFilterQuery } from "./observation-query";

const router = Router();

/** GET /api/analytics/tests/:testId/assignment-progress — the table. */
router.get(
  "/tests/:testId/assignment-progress",
  requirePermission("analytics.read"),
  requireTestScope("analytics", "testId"),
  async (req: Request, res: Response) => {
    try {
      const { testId } = req.params;
      res.json(await readAssignmentProgress(testId, readTestFilterQuery(req, testId)));
    } catch (error) {
      logger.error("Assignment progress error: " + (error as Error).message);
      res.status(500).json({ error: "Failed to load assignment progress" });
    }
  },
);

/**
 * GET /api/analytics/tests/:testId/assignment-progress/people?row= — people of one row: a group id,
 * `none` for «Без группы» or `total` for «Итого».
 */
router.get(
  "/tests/:testId/assignment-progress/people",
  requirePermission("analytics.read"),
  requireTestScope("analytics", "testId"),
  async (req: Request, res: Response) => {
    const { row } = req.query;
    if (typeof row !== "string" || !row) {
      res.status(400).json({ error: "row is required" });
      return;
    }
    try {
      const { testId } = req.params;
      const result = await readAssignmentPeople(testId, readTestFilterQuery(req, testId), row);
      if (result) res.json(result);
      else res.status(404).json({ error: "Row not found" });
    } catch (error) {
      logger.error("Assignment people error: " + (error as Error).message);
      res.status(500).json({ error: "Failed to load assignment people" });
    }
  },
);

export default router;
