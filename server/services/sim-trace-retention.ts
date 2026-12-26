/**
 * @module server/services/sim-trace-retention
 * @description Steps П2 and П5 (PLAN_sim_trace.md, П2-8): the daily removal of trace chunks past their test's
 * retention period (`tests.sim_trace_retention_days`). Only the raw trace goes: the run's protocol, the answer and
 * the grade stay. A shortened period removes the older trace at the next pass; a longer one cannot bring back
 * what is gone. The first pass runs a few minutes after start, so a restart never stacks it on the boot.
 */
import { logger } from "../logger";
import { storage } from "../storage";

/** One pass a day. */
export const SIM_TRACE_SWEEP_INTERVAL_MS = 24 * 60 * 60_000;

/**
 * Remove expired trace chunks once.
 *
 * @param now The moment the periods are counted back from.
 * @returns How many chunks were removed.
 */
export async function sweepSimTraces(now: Date = new Date()): Promise<number> {
  const removed = await storage.sweepExpiredSimTraces(now);
  if (removed > 0) logger.info(`П5: удалено кусков следа сценария по сроку хранения — ${removed}`, "analytics");
  return removed;
}

/**
 * Start the daily removal: the first pass after `delayMs`, then every `intervalMs`. Timers never hold the process.
 *
 * @param delayMs    Delay of the first pass.
 * @param intervalMs Interval between passes.
 */
export function startSimTraceRetention(delayMs = 5 * 60_000, intervalMs = SIM_TRACE_SWEEP_INTERVAL_MS): void {
  const run = () => {
    void sweepSimTraces().catch((error) => {
      logger.warn("П5: удаление следа сценария по сроку сорвалось — " + (error as Error).message, "analytics");
    });
  };
  setTimeout(run, delayMs).unref();
  setInterval(run, intervalMs).unref();
}
