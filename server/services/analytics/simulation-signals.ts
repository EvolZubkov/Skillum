/**
 * @module server/services/analytics/simulation-signals
 * @description Step П6 (PLAN_sim_trace_analytics.md, П6-17): distractions and pastes of a scenario run, read from its
 * full trace. A sign, not a verdict: nothing here changes the grade or the outcome, and the captions never call it
 * a violation — a paste from one's own draft is «not from the scenario» too.
 *
 * What a run's trace tells:
 *
 *   - left the tab (`hidden` … `visible`), with the time away; a run that ended away counts up to the trace's end;
 *   - left full screen (`fullscreenExit` … `fullscreenEnter`), with the time out and whether it came back;
 *   - pasted text not from the scenario: a `paste` that nothing was copied for earlier in the run — no `copy` or
 *     `cut` of the trace (in a field of the scene or on the task panel) and no «Скопировать» operation of the
 *     protocol (`copy`);
 *   - copied the task text: a `copy` outside the fields of the scene. The scene is images, its only text is in its
 *     fields; a copy without a field is the task panel (or a console's output, which the trace does not tell apart).
 *
 * The signs of a run do not change once its trace is whole, and reading a trace means decompressing all its chunks,
 * so they are kept in memory per run, keyed by what is stored of it: a new chunk gives a new key.
 */
import type { SimEvent } from "@shared/sim/contract";
import type { ReadTrace } from "@shared/sim/trace-read";
import { storage } from "../../storage";
import { simTraceRunKey, type SimTraceRunKey } from "../../storage/sim-trace-keys";
import { loadRunTraces } from "./sim-trace-load";

/** The signs of one run with a trace. */
export interface RunSignals {
  /** Time away from the tab, ms, summed over the run; 0 — never left. */
  awayMs: number;
  /** Times the tab was left. */
  awayCount: number;
  /** Times full screen was left. */
  fullscreenExits: number;
  /** Time out of full screen, ms, summed. */
  fullscreenOutMs: number;
  /** Full screen was left and never entered again before the trace's end. */
  fullscreenNotReturned: boolean;
  /** Fields pasted into with nothing copied before; `""` — a paste outside a field. Distinct, in order. */
  foreignPasteFields: string[];
  /** The task text was copied. */
  taskCopy: boolean;
  /** Fields pasted into after the task text was copied. Distinct, in order. */
  taskPasteFields: string[];
}

/**
 * The signs of one run.
 *
 * @param trace The run's read trace.
 * @param protocol The run's protocol; its «Скопировать» operations count as copying.
 * @returns The signs.
 */
export function runSignals(trace: ReadTrace, protocol: readonly SimEvent[] | null): RunSignals {
  const protocolCopies = (protocol ?? []).filter((e) => e.type === "copy").map((e) => e.t);
  let awayMs = 0;
  let awayCount = 0;
  let awaySince: number | null = null;
  let fullscreenExits = 0;
  let fullscreenOutMs = 0;
  let outSince: number | null = null;
  let copiedAt: number | null = null;
  let taskCopiedAt: number | null = null;
  const foreign: string[] = [];
  const taskPaste: string[] = [];
  const addOnce = (list: string[], value: string) => {
    if (!list.includes(value)) list.push(value);
  };
  for (const e of trace.events) {
    switch (e.kind) {
      case "hidden":
        if (awaySince === null) {
          awaySince = e.t;
          awayCount += 1;
        }
        break;
      case "visible":
        if (awaySince !== null) awayMs += Math.max(0, e.t - awaySince);
        awaySince = null;
        break;
      case "fullscreenExit":
        fullscreenExits += 1;
        if (outSince === null) outSince = e.t;
        break;
      case "fullscreenEnter":
        if (outSince !== null) fullscreenOutMs += Math.max(0, e.t - outSince);
        outSince = null;
        break;
      case "copy":
      case "cut":
        if (copiedAt === null) copiedAt = e.t;
        if (e.kind === "copy" && typeof e.a !== "string" && taskCopiedAt === null) taskCopiedAt = e.t;
        break;
      case "paste": {
        const field = typeof e.a === "string" ? e.a : "";
        const copiedBefore = (copiedAt !== null && copiedAt <= e.t) || protocolCopies.some((t) => t <= e.t);
        if (!copiedBefore) addOnce(foreign, field);
        else if (taskCopiedAt !== null && taskCopiedAt <= e.t && field !== "") addOnce(taskPaste, field);
        break;
      }
      default:
        break;
    }
  }
  if (awaySince !== null) awayMs += Math.max(0, trace.end - awaySince);
  if (outSince !== null) fullscreenOutMs += Math.max(0, trace.end - outSince);
  return {
    awayMs,
    awayCount,
    fullscreenExits,
    fullscreenOutMs,
    fullscreenNotReturned: outSince !== null,
    foreignPasteFields: foreign,
    taskCopy: taskCopiedAt !== null,
    taskPasteFields: taskPaste,
  };
}

/** How many runs' signs the memory keeps. */
export const SIGNALS_CACHE_LIMIT = 50_000;

/** Runs read from the database in one go: bounds the memory a first reading of a large selection takes. */
const LOAD_BATCH = 50;

const cache = new Map<string, RunSignals>();

/** A run of a question with its protocol, as the analytics knows it. */
export type SignalRun = SimTraceRunKey & { protocol: readonly SimEvent[] | null };

/**
 * The signs of every run of the set that has a trace.
 *
 * @param questionId The scenario question.
 * @param runs The runs, with their protocols.
 * @returns Signs by `simTraceRunKey`; a run without a stored chunk is absent.
 */
export async function signalsOfRuns(questionId: string, runs: readonly SignalRun[]): Promise<Map<string, RunSignals>> {
  const out = new Map<string, RunSignals>();
  if (runs.length === 0) return out;
  const byKey = new Map(runs.map((r) => [simTraceRunKey(r), r]));
  const presence = await storage.getSimTracePresence(questionId, runs);
  const missing: Array<{ run: SignalRun; key: string; cacheKey: string }> = [];
  for (const p of presence) {
    const key = simTraceRunKey({ ...p.owner, runStartedAt: p.runStartedAt });
    const run = byKey.get(key);
    if (!run) continue;
    const cacheKey = `${key}:${p.chunks}:${p.bytes}`;
    const known = cache.get(cacheKey);
    if (known) {
      out.set(key, known);
      continue;
    }
    missing.push({ run, key, cacheKey });
  }
  for (let i = 0; i < missing.length; i += LOAD_BATCH) {
    const batch = missing.slice(i, i + LOAD_BATCH);
    const traces = await loadRunTraces(questionId, batch.map((m) => m.run));
    for (const { run, key, cacheKey } of batch) {
      const trace = traces.get(key);
      if (!trace) continue;
      const signals = runSignals(trace, run.protocol);
      cache.set(cacheKey, signals);
      out.set(key, signals);
    }
  }
  while (cache.size > SIGNALS_CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  return out;
}

/** Test seam: empty the memory. */
export function resetSignalsCache(): void {
  cache.clear();
}
