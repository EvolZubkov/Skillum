/**
 * @module server/services/analytics/simulation-runs
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 5; П6-6, П6-7, П6-15, П6-17; wireframe states 2.11 and
 * 2.12): the runs of a scenario question one by one — the «Прогоны» tab, from which a replay is opened, and the run of
 * one answer in the «Детали попытки» window.
 *
 * A row is an ANSWER: a run replaced by a retry within the same attempt (П2-5) has a trace but no answer, so it is not
 * in the list. Per run:
 *
 *   - the outcome, the declared route the run took (`analyzeRun`, the function grading uses) or «вне маршрутов», the
 *     efficiency and the lostness (both of a run that reached the finale only), with the optimum baked by the server;
 *   - the time, misses and hints of the run;
 *   - the distractions of its trace (П6-17): time away from the tab and how many times, leaving full screen, a paste of
 *     text not copied in the scenario. A sign, not a verdict; a run without a trace has none known (`null`);
 *   - the trace (П6-7): «Записан», «Обрезан» (a chunk carries the size-limit flag), «Удалён по сроку» (no chunks and the
 *     run is older than the test's retention term), «Не записан» (a web attempt without chunks: taken before the
 *     trace was written, or its recording never reached the server), «Не пишется» (a package built before the trace
 *     was written, a passage loaded from an LMS report export);
 *   - what a replay can show: the trace, the protocol only, or nothing (an imported passage has neither).
 *
 * The list is ordered newest first by default and is sorted and filtered here, then cut into portions: the client
 * holds only what it shows.
 */
import type { Outcome, SimResult } from "@shared/sim/contract";
import type { ScenarioInput } from "@shared/sim/upgrade";
import { analyzeRun } from "@shared/sim/analysis";
import { playable } from "@shared/sim/variant";
import type { BakedOptimum } from "@shared/sim/grade";
import { isSimulation } from "@shared/questions/question-type";
import { scenarioOf } from "@shared/sim/upgrade";
import { logger } from "../../logger";
import { storage } from "../../storage";
import { simTraceRunKey, type SimTraceOwner, type SimTraceRunKey } from "../../storage/sim-trace-keys";
import { optimumForQuestion } from "../sim/optimum-cache";
import type { SimTraceRunPresence } from "../../storage/sim-traces-repository";
import { signalsOfRuns, type RunSignals } from "./simulation-signals";
import { OUTCOME_LABEL, readSimRun, type SimFact } from "./simulation-stats";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The rows of one portion at most. */
export const RUNS_PAGE_MAX = 200;

/** The trace of a run (П6-7). */
export type TraceState = "recorded" | "truncated" | "expired" | "missing" | "none";

/** Where a run's replay comes from; `null` — nothing to replay. */
export type ReplaySource = "trace" | "protocol" | null;

/** The distractions of a run with a trace (П6-17). */
export interface RunDistractions {
  /** Times the tab was left. */
  awayCount: number;
  /** Time away from the tab, ms. */
  awayMs: number;
  /** Times full screen was left. */
  fullscreenExits: number;
  /** Time out of full screen, ms. */
  fullscreenOutMs: number;
  /** Text not copied in the scenario was pasted. */
  foreignPaste: boolean;
}

/** The route of a run: a declared one, or the finale reached past every route. */
export type RunRoute = { kind: "route"; title: string } | { kind: "off" };

/** One run, as the list row and the attempt window show it. */
export interface RunSummary {
  /** The run's key (`simTraceRunKey`): the address of its replay; `null` — the run has no key (an imported passage). */
  key: string | null;
  outcome: Outcome;
  outcomeLabel: string;
  /** The device played, by its title; `null` — the run does not name one. */
  device: string | null;
  /** `null` — the run did not reach the finale, or has no protocol. */
  route: RunRoute | null;
  efficiency: number | null;
  lostness: number | null;
  durationMs: number | null;
  misses: number;
  hints: number;
  /** `null` — the run has no trace, and its distractions are not known. */
  distractions: RunDistractions | null;
  trace: TraceState;
  replay: ReplaySource;
}

/** A row of the «Прогоны» tab. */
export interface RunRow extends RunSummary {
  attemptId: string;
  /** The participant, as the attempts list shows them (a pseudonym for an anonymized import). */
  who: string;
  /** When the run started; `null` — not known. */
  at: string | null;
}

/** A fact of the selection with what a row needs beyond the answer. */
export type RunSourceFact = SimFact & {
  attemptId: string;
  /** The run its trace is stored under; `null` — none can exist (an import, a run without a start). */
  run: SimTraceRunKey | null;
  who?: string;
  /** The passage's start, when the answer does not carry the run's own. */
  at?: string | null;
};

/** The distractions filter. */
export type DistractionsFilter = "" | "with" | "without";

/** The sortable columns. */
export type RunSortKey = "who" | "at" | "device" | "outcome" | "route" | "efficiency" | "lostness" | "duration" | "trace";

/** What the list is asked for. */
export interface RunsRequest {
  device?: string | null;
  optimum?: BakedOptimum | null;
  /** The test's retention term of traces, days. */
  retentionDays: number;
  now?: Date;
  outcome?: Outcome | "";
  distractions?: DistractionsFilter;
  trace?: TraceState | "";
  sort?: { key: RunSortKey; dir: "asc" | "desc" } | null;
  offset?: number;
  limit?: number;
}

/** The «Прогоны» tab. */
export interface SimulationRunsView {
  /** Runs of the selection and the device, before the filters. */
  runs: number;
  /** Of them, with a stored trace. */
  traced: number;
  /** Rows that pass the filters. */
  total: number;
  offset: number;
  rows: RunRow[];
  /** The outcomes met, for the filter, in the order of the outcomes. */
  outcomes: Array<{ value: Outcome; label: string }>;
}

/** The context of one run's summary. */
export interface RunContext {
  presence: SimTraceRunPresence | null;
  signals: RunSignals | null;
  optimum?: BakedOptimum | null;
  retentionDays: number;
  now: number;
}

const OUTCOME_ORDER: readonly Outcome[] = ["success", "finale", "partial", "declared", "fail", "exited", "timeout"];
const TRACE_ORDER: readonly TraceState[] = ["recorded", "truncated", "expired", "missing", "none"];

/**
 * Whether a run without stored chunks is past the test's retention term.
 *
 * @param runStartedAt The run's start.
 * @param retentionDays The term, days.
 * @param now Now, ms.
 */
export function pastRetention(runStartedAt: string, retentionDays: number, now: number): boolean {
  const started = Date.parse(runStartedAt);
  return Number.isFinite(started) && now - started > retentionDays * DAY_MS;
}

/**
 * The trace of a run (П6-7).
 *
 * @param run The run's key; `null` — no trace can exist.
 * @param presence What is stored of it.
 * @param retentionDays The test's term.
 * @param now Now, ms.
 */
export function traceStateOf(run: SimTraceRunKey | null, presence: SimTraceRunPresence | null, retentionDays: number, now: number): TraceState {
  if (run === null) return "none";
  if (presence) return presence.truncated ? "truncated" : "recorded";
  if (pastRetention(run.runStartedAt, retentionDays, now)) return "expired";
  // A web attempt always records; a package run records only from a package built with the trace.
  return "attemptId" in run ? "missing" : "none";
}

/**
 * The distractions of a run from its signs; `null` — no trace.
 *
 * @param signals The signs of the run's trace.
 */
function distractionsOf(signals: RunSignals | null): RunDistractions | null {
  if (!signals) return null;
  return {
    awayCount: signals.awayCount,
    awayMs: signals.awayMs,
    fullscreenExits: signals.fullscreenExits,
    fullscreenOutMs: signals.fullscreenOutMs,
    foreignPaste: signals.foreignPasteFields.length > 0,
  };
}

/** The run was distracted: left the tab or full screen, or pasted text from outside. */
function distracted(d: RunDistractions): boolean {
  return d.awayCount > 0 || d.awayMs > 0 || d.fullscreenExits > 0 || d.foreignPaste;
}

/**
 * The summary of one answer's run.
 *
 * @param input The scenario of the question.
 * @param fact The answer, with the run its trace is stored under.
 * @param ctx What is stored of the run, its signs, the optimum and the retention term.
 * @returns The summary; `null` — the answer is not a run.
 */
export function summarizeRun(input: ScenarioInput, fact: SimFact & { run: SimTraceRunKey | null }, ctx: RunContext): RunSummary | null {
  const run = readSimRun(fact.answer);
  if (!run) return null;
  const trace = traceStateOf(fact.run, ctx.presence, ctx.retentionDays, ctx.now);
  let route: RunRoute | null = null;
  let efficiency: number | null = null;
  let lostness: number | null = null;
  if (run.events) {
    try {
      const result = { ...(fact.answer as SimResult), events: run.events };
      const analysis = analyzeRun(input, result, run.device && ctx.optimum?.[run.device] ? { optimum: ctx.optimum[run.device] } : {});
      const reached = result.goal?.end === "final" || result.outcome === "finale";
      if (reached) {
        lostness = analysis.lostness;
        efficiency = analysis.efficiency;
        // «Вне маршрутов» only where there are routes to be off: an exploratory device has none, and its run has no route.
        const routes = playable(input, run.device ?? undefined).routes;
        route = analysis.route ? { kind: "route", title: analysis.route.title } : routes.length > 0 ? { kind: "off" } : null;
      }
    } catch {
      // A run of a device the scenario no longer has: its route and metrics are not known.
    }
  }
  const recorded = trace === "recorded" || trace === "truncated";
  return {
    key: fact.run ? simTraceRunKey(fact.run) : null,
    outcome: run.outcome,
    outcomeLabel: OUTCOME_LABEL[run.outcome],
    device: run.device ? input.variants.find((v) => v.id === run.device)?.title ?? run.device : null,
    route,
    efficiency,
    lostness,
    durationMs: run.durationMs ?? fact.latencyMs,
    misses: run.counts.misses,
    hints: run.counts.hints,
    distractions: recorded ? distractionsOf(ctx.signals) : null,
    trace,
    replay: fact.run === null ? null : recorded ? "trace" : run.events ? "protocol" : null,
  };
}

/** The value a column sorts by; `null` goes last either way. */
function sortValue(row: RunRow, key: RunSortKey): string | number | null {
  switch (key) {
    case "who": return row.who;
    case "at": return row.at;
    case "device": return row.device;
    case "outcome": return OUTCOME_ORDER.indexOf(row.outcome);
    case "route": return row.route === null ? null : row.route.kind === "route" ? row.route.title : "\uffff";
    case "efficiency": return row.efficiency;
    case "lostness": return row.lostness;
    case "duration": return row.durationMs;
    case "trace": return TRACE_ORDER.indexOf(row.trace);
    default: return null;
  }
}

function compare(a: string | number, b: string | number): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "ru");
}

/**
 * The «Прогоны» tab from runs whose stored traces and signs are already known.
 *
 * @param input The scenario of the question.
 * @param facts The answers of the page's selection.
 * @param stored What is stored, by `simTraceRunKey`.
 * @param signals The signs of the runs with a trace, by `simTraceRunKey`.
 * @param request The device, the filters, the order and the portion.
 */
export function buildSimulationRuns(
  input: ScenarioInput,
  facts: readonly RunSourceFact[],
  stored: ReadonlyMap<string, SimTraceRunPresence>,
  signals: ReadonlyMap<string, RunSignals>,
  request: RunsRequest,
): SimulationRunsView {
  const known = input.variants.map((v) => v.id);
  const device = request.device && known.includes(request.device) ? request.device : null;
  const now = (request.now ?? new Date()).getTime();
  const all: RunRow[] = [];
  for (const fact of facts) {
    const run = readSimRun(fact.answer);
    if (!run || (device !== null && run.device !== device)) continue;
    const key = fact.run ? simTraceRunKey(fact.run) : null;
    const summary = summarizeRun(input, fact, {
      presence: key ? stored.get(key) ?? null : null,
      signals: key ? signals.get(key) ?? null : null,
      optimum: request.optimum,
      retentionDays: request.retentionDays,
      now,
    });
    if (!summary) continue;
    all.push({ ...summary, attemptId: fact.attemptId, who: fact.who ?? "Неизвестный участник", at: fact.run?.runStartedAt ?? fact.at ?? null });
  }

  const outcomes = OUTCOME_ORDER.filter((o) => all.some((r) => r.outcome === o)).map((value) => ({ value, label: OUTCOME_LABEL[value] }));
  const rows = all.filter((r) => {
    if (request.outcome && r.outcome !== request.outcome) return false;
    if (request.trace && r.trace !== request.trace) return false;
    // A run without a trace is in neither: whether it was distracted is not known.
    if (request.distractions === "with" && !(r.distractions && distracted(r.distractions))) return false;
    if (request.distractions === "without" && !(r.distractions && !distracted(r.distractions))) return false;
    return true;
  });

  const sort = request.sort ?? { key: "at" as const, dir: "desc" as const };
  const sign = sort.dir === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    const va = sortValue(a, sort.key);
    const vb = sortValue(b, sort.key);
    if (va === null || vb === null) {
      if (va !== vb) return va === null ? 1 : -1;
    } else {
      const c = compare(va, vb);
      if (c !== 0) return sign * c;
    }
    // Ties: newest first.
    return compare(b.at ?? "", a.at ?? "");
  });

  const offset = Math.max(0, request.offset ?? 0);
  const limit = Math.min(Math.max(1, request.limit ?? RUNS_PAGE_MAX), RUNS_PAGE_MAX);
  return {
    runs: all.length,
    traced: all.filter((r) => r.trace === "recorded" || r.trace === "truncated").length,
    total: rows.length,
    offset,
    rows: rows.slice(offset, offset + limit),
    outcomes,
  };
}

/**
 * The «Прогоны» tab of a scenario question: what is stored of the runs and their signs read, the list built.
 *
 * @param input The scenario of the question.
 * @param questionId The question.
 * @param facts The answers of the page's selection.
 * @param request The device, the filters, the order and the portion.
 */
export async function simulationRunsOf(
  input: ScenarioInput,
  questionId: string,
  facts: readonly RunSourceFact[],
  request: RunsRequest,
): Promise<SimulationRunsView> {
  const runs = facts.flatMap((f) => (f.run ? [{ ...f.run, protocol: readSimRun(f.answer)?.events ?? null }] : []));
  const presence = runs.length > 0 ? await storage.getSimTracePresence(questionId, runs) : [];
  const stored = new Map(presence.map((p) => [simTraceRunKey({ ...p.owner, runStartedAt: p.runStartedAt }), p]));
  const signals = await signalsOfRuns(questionId, runs.filter((r) => stored.has(simTraceRunKey(r))));
  return buildSimulationRuns(input, facts, stored, signals, request);
}

/**
 * The run of one answer, for the «Детали попытки» window (П6-15).
 *
 * @param input The scenario of the question.
 * @param questionId The question.
 * @param fact The answer with the run its trace is stored under.
 * @param options The optimum and the test's retention term.
 * @returns The summary; `null` — the answer is not a run.
 */
export async function simulationRunOfAnswer(
  input: ScenarioInput,
  questionId: string,
  fact: SimFact & { run: SimTraceRunKey | null },
  options: { optimum?: BakedOptimum | null; retentionDays: number; now?: Date },
): Promise<RunSummary | null> {
  if (!readSimRun(fact.answer)) return null;
  const now = (options.now ?? new Date()).getTime();
  if (!fact.run) return summarizeRun(input, fact, { presence: null, signals: null, optimum: options.optimum, retentionDays: options.retentionDays, now });
  const protocol = readSimRun(fact.answer)?.events ?? null;
  const [presence] = await storage.getSimTracePresence(questionId, [fact.run]);
  const signals = presence ? (await signalsOfRuns(questionId, [{ ...fact.run, protocol }])).get(simTraceRunKey(fact.run)) ?? null : null;
  return summarizeRun(input, fact, { presence: presence ?? null, signals, optimum: options.optimum, retentionDays: options.retentionDays, now });
}

/**
 * The `run` field of an answer in the «Детали попытки» window (П6-15): the run of a scenario answer, read the way the
 * «Прогоны» tab reads it. This is an analytics read; the answer and the attempt are not changed.
 *
 * @param question The question of the answer.
 * @param answer The stored answer.
 * @param owner Whose trace it would be: the web attempt or the telemetry passage; `null` — an imported passage.
 * @param retentionDays The test's retention term of traces, days.
 * @returns The run; `null` — not a scenario answer, not a run, or its trace could not be read.
 */
export async function attemptAnswerRun(
  question: { id: string; type: string; dataJson: unknown },
  answer: unknown,
  owner: SimTraceOwner | null,
  retentionDays: number,
): Promise<RunSummary | null> {
  if (!isSimulation(question.type)) return null;
  const input = scenarioOf(question.dataJson);
  if (!input) return null;
  const startedAt = (answer as { startedAt?: unknown } | null)?.startedAt;
  const run = owner && typeof startedAt === "string" && startedAt !== "" ? { ...owner, runStartedAt: startedAt } : null;
  try {
    return await simulationRunOfAnswer(input, question.id, { answer, earnedPoints: null, possiblePoints: null, latencyMs: null, run }, {
      optimum: optimumForQuestion(question),
      retentionDays,
    });
  } catch (error) {
    // The window shows the attempt either way: a trace that could not be read only takes away the run's rows.
    logger.warn(`П6: прогон ответа не прочитан — ${(error as Error).message}`);
    return null;
  }
}
