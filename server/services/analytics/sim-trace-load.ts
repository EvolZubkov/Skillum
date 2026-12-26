/**
 * @module server/services/analytics/sim-trace-load
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 1): loading the stored full trace of scenario runs for
 * analytics. A chunk is stored as it came — gzip bytes or JSON text (`sim_traces.encoding`); this module decodes it
 * with the standard `node:zlib` and hands the chunks of each run to `shared/sim/trace-read`. A chunk that does not
 * decode, does not parse or is not a readable chunk is left out, so reading shows it as a gap rather than failing
 * the whole run.
 *
 * Reading only: nothing here writes, and grading never reads the trace.
 */
import { gunzipSync } from "node:zlib";
import { storage } from "../../storage";
import { isTraceChunk, readTrace, type ReadTrace } from "@shared/sim/trace-read";
import type { TraceChunk } from "@shared/sim/trace-codec";
import { simTraceRunKey, type SimTraceRunKey } from "../../storage/sim-trace-keys";

/**
 * Decode a stored chunk body.
 *
 * @param encoding `sim_traces.encoding`.
 * @param body The stored bytes.
 * @returns The chunk, or `null` when the body is damaged or of an unknown format.
 */
export function decodeStoredTraceChunk(encoding: "gzip" | "json", body: Buffer): TraceChunk | null {
  try {
    const text = encoding === "gzip" ? gunzipSync(body).toString("utf8") : body.toString("utf8");
    const parsed: unknown = JSON.parse(text);
    return isTraceChunk(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Load and read the traces of a set of runs of one question.
 *
 * @param questionId The scenario question.
 * @param runs The runs.
 * @returns The read trace of each run that has at least one stored chunk, keyed by `simTraceRunKey`.
 */
export async function loadRunTraces(questionId: string, runs: readonly SimTraceRunKey[]): Promise<Map<string, ReadTrace>> {
  const stored = await storage.getSimTraceChunks(questionId, runs);
  const byRun = new Map<string, { run: string; chunks: TraceChunk[] }>();
  for (const row of stored) {
    const key = simTraceRunKey({ ...row.owner, runStartedAt: row.runStartedAt });
    let entry = byRun.get(key);
    if (!entry) {
      entry = { run: row.runStartedAt, chunks: [] };
      byRun.set(key, entry);
    }
    const chunk = decodeStoredTraceChunk(row.encoding, row.body);
    if (chunk) entry.chunks.push(chunk);
  }
  const out = new Map<string, ReadTrace>();
  for (const [key, { run, chunks }] of byRun) out.set(key, readTrace(run, chunks));
  return out;
}
