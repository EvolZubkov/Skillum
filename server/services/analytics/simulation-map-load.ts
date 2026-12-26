/**
 * @module server/services/analytics/simulation-map-load
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 4, П6-8): reading the traces the «Карта» tab is built from,
 * and the cache of the built view.
 *
 * Of the runs of the selection whose trace is stored, the last {@link MAP_RUNS_LIMIT} (by the run's start) are read;
 * the view tells how many were stored, so the caption can say «по 500 последним». With a device cut both the count and
 * the last runs are taken among the runs of that device: a cut must not read another device's traces in place of its
 * own. A run without chunks older than the test's retention term is «удалён по сроку» (П6-7).
 *
 * The view is kept in the process's memory by the test, the question, the selection, the device and the state, plus a
 * signature of the stored chunks of the runs read — a new chunk of any of them changes the signature and the view is
 * built again; another selection is another key. At most {@link MAP_CACHE_LIMIT} views are kept, the oldest go first.
 */
import { storage } from "../../storage";
import { simTraceRunKey, type SimTraceRunKey } from "../../storage/sim-trace-keys";
import type { ScenarioInput } from "@shared/sim/upgrade";
import { loadRunTraces } from "./sim-trace-load";
import { buildSimulationMap, MAP_RUNS_LIMIT, type MapFact, type SimulationMapView } from "./simulation-map";
import { readSimRun, type SimFact } from "./simulation-stats";
import { pastRetention } from "./simulation-runs";

/** Views kept in memory. */
export const MAP_CACHE_LIMIT = 30;

const cache = new Map<string, SimulationMapView>();

/** A fact of the selection with the run its trace is stored under; `run` `null` — no trace can exist (import). */
export type MapSourceFact = SimFact & { run: SimTraceRunKey | null; who?: string };

/** What the cache is keyed by, besides the chunks. */
export interface MapRequest {
  testId: string;
  questionId: string;
  /** The page's conditions, normalized: the same selection gives the same text. */
  selection: string;
  device: string | null;
  state: string | null;
  /** The test's retention term of traces, days. */
  retentionDays: number;
  /** Now, for the retention term. */
  now?: Date;
}

/** Forget every view: tests, and a deletion of traces. */
export function resetMapCache(): void {
  cache.clear();
}

/**
 * The «Карта» tab of a scenario question: the traces of the last runs read, the view built or taken from the cache.
 *
 * @param input The scenario of the question.
 * @param facts The answers of the page's selection with their trace runs.
 * @param request The keys of the view.
 */
export async function simulationMapOf(input: ScenarioInput, facts: readonly MapSourceFact[], request: MapRequest): Promise<SimulationMapView> {
  const runs = facts.flatMap((f) => (f.run ? [f.run] : []));
  const presence = runs.length > 0 ? await storage.getSimTracePresence(request.questionId, runs) : [];
  const stored = new Map(presence.map((p) => [simTraceRunKey({ ...p.owner, runStartedAt: p.runStartedAt }), p]));
  // The same device test the view applies: an unknown device is no cut.
  const cut = request.device !== null && input.variants.some((v) => v.id === request.device) ? request.device : null;
  const recorded = facts
    .filter((f) => f.run && stored.has(simTraceRunKey(f.run)))
    .filter((f) => cut === null || readSimRun(f.answer)?.device === cut)
    .sort((a, b) => (a.run!.runStartedAt < b.run!.runStartedAt ? 1 : a.run!.runStartedAt > b.run!.runStartedAt ? -1 : 0));
  const read = recorded.slice(0, MAP_RUNS_LIMIT);
  const signature = read.map((f) => {
    const p = stored.get(simTraceRunKey(f.run!))!;
    return `${p.chunks}:${p.maxSeq}:${p.bytes}`;
  }).join(",");
  const key = [request.testId, request.questionId, request.selection, request.device ?? "", request.state ?? "", recorded.length, signature].join("|");
  const known = cache.get(key);
  if (known) {
    // Most recently used goes last.
    cache.delete(key);
    cache.set(key, known);
    return known;
  }

  const traces = await loadRunTraces(request.questionId, read.map((f) => f.run!));
  const readKeys = new Set(read.map((f) => simTraceRunKey(f.run!)));
  const now = (request.now ?? new Date()).getTime();
  const mapFacts: MapFact[] = facts.map((f) => {
    const runKey = f.run ? simTraceRunKey(f.run) : null;
    const isStored = runKey !== null && stored.has(runKey);
    const expired = !isStored && f.run !== null && pastRetention(f.run.runStartedAt, request.retentionDays, now);
    return {
      ...f,
      run: runKey ?? undefined,
      trace: runKey !== null && readKeys.has(runKey) ? traces.get(runKey) ?? null : null,
      traceState: isStored ? "recorded" : expired ? "expired" : "none",
    };
  });
  const view = buildSimulationMap(input, mapFacts, { device: request.device, state: request.state, tracedTotal: recorded.length });
  cache.set(key, view);
  while (cache.size > MAP_CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  return view;
}
