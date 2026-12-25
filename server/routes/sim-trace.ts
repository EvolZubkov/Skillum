/**
 * @module server/routes/sim-trace
 * @description Steps П2 and П5 (PLAN_sim_trace.md, П2-12): `POST /api/attempts/:attemptId/sim-trace` — the web
 * player sends a chunk of a scenario run's full trace by its own route (v2-design.md, 3.3). The attempt is the
 * sender's; the question is in the attempt's delivered form and is a scenario; the attempt is running or finished
 * no longer than 15 minutes ago (the last chunk may arrive after `finish`). A repeated chunk answers 200 without a
 * second row. A failure here never affects the run: the player swallows it.
 */
import { Router } from "express";
import { storage } from "../storage";
import { requirePermission } from "../middleware/auth";
import { logger } from "../logger";
import { variantQuestionIds } from "../services/analytics/test-answer-facts";
import { isSimTraceRejection, readSimTraceChunk, SimTraceRateLimit, storeSimTraceChunk } from "../services/sim-trace-intake";

const router = Router();

/** After `finish` the last chunks are still taken this long. */
export const SIM_TRACE_AFTER_FINISH_MS = 15 * 60 * 1000;

/** Chunks a minute per attempt (a chunk every 10 s is 6). */
const perAttempt = new SimTraceRateLimit(60);

router.post("/attempts/:attemptId/sim-trace", requirePermission("attempts.take"), async (req, res) => {
  try {
    const attempt = await storage.getAttempt(req.params.attemptId);
    if (!attempt) return res.status(404).json({ error: "Attempt not found" });
    if (attempt.userId !== req.session.userId) return res.status(403).json({ error: "Forbidden" });
    const now = new Date();
    if (attempt.finishedAt && now.getTime() - new Date(attempt.finishedAt).getTime() > SIM_TRACE_AFTER_FINISH_MS) {
      return res.status(409).json({ error: "Attempt finished" });
    }
    if (!perAttempt.take(attempt.id)) return res.status(429).json({ error: "Trace rate limit exceeded" });

    const chunk = readSimTraceChunk(req.body);
    if (isSimTraceRejection(chunk)) return res.status(chunk.status).json({ error: chunk.error });

    if (!variantQuestionIds(attempt.variantJson).includes(chunk.questionId)) {
      return res.status(422).json({ error: "Question is not in the attempt" });
    }
    const question = await storage.getQuestion(chunk.questionId);
    if (question && question.type !== "simulation") return res.status(422).json({ error: "Question is not a scenario" });

    const stored = await storeSimTraceChunk({ testId: attempt.testId, attemptId: attempt.id }, chunk, now);
    if (typeof stored !== "string") return res.status(stored.status).json({ error: stored.error });
    res.json({ stored: stored === "stored" });
  } catch (error) {
    logger.error("Sim trace chunk error: " + (error as Error).message);
    res.status(500).json({ error: "Failed to store the trace chunk" });
  }
});

export default router;
