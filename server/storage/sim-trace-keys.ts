/**
 * @module server/storage/sim-trace-keys
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 1): how a run of a scenario question is named when its
 * stored trace is read. Kept apart from the repository so that services and their tests can use the key without
 * loading the database module.
 */

/** Who a trace belongs to: a web attempt or a telemetry passage. */
export type SimTraceOwner = { attemptId: string } | { scormAttemptId: string };

/** One run of a scenario question: its owner and `SimResult.startedAt`. */
export type SimTraceRunKey = SimTraceOwner & { runStartedAt: string };

/**
 * A stable text key of a run, for maps: owner kind, owner id, run.
 *
 * @param run The run.
 * @returns The key.
 */
export function simTraceRunKey(run: SimTraceRunKey): string {
  return "attemptId" in run ? `a:${run.attemptId}:${run.runStartedAt}` : `s:${run.scormAttemptId}:${run.runStartedAt}`;
}

/**
 * The run named by a {@link simTraceRunKey} key — the address of a replay (П6-9). The run's time carries colons of
 * its own, so only the first two separate the parts.
 *
 * @param key The key.
 * @returns The run; `null` — not a key of a run.
 */
export function parseSimTraceRunKey(key: string): SimTraceRunKey | null {
  const first = key.indexOf(":");
  const second = first < 0 ? -1 : key.indexOf(":", first + 1);
  if (second < 0) return null;
  const kind = key.slice(0, first);
  const id = key.slice(first + 1, second);
  const runStartedAt = key.slice(second + 1);
  if (id === "" || runStartedAt === "" || !Number.isFinite(Date.parse(runStartedAt))) return null;
  if (kind === "a") return { attemptId: id, runStartedAt };
  if (kind === "s") return { scormAttemptId: id, runStartedAt };
  return null;
}
