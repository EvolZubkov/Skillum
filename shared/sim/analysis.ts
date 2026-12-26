/**
 * @module shared/sim/analysis
 *
 * What a run says beyond its outcome (`docs/specs/sim-scenario/v2-design.md`, sections 2.4, 2.5,
 * 4.2): its cost against the optimum, the route taken, efficiency, lostness — and the four axes of
 * the `axes` scoring model.
 *
 * Two layers. {@link analyzeRun} depends on the scenario and the run only: the analytics of a
 * research scenario reads it as is. {@link axesOf} adds what the TEST decides — partial credit,
 * penalties, which axes take part. The axes multiply: a missed goal is 0, a flawless run on the best
 * route is 1.
 *
 * The optimum is the cheapest declared route (decision 82, `./optimum`), searched once per device
 * view. The route a run took is recognised by replaying it (`./replay`): a route counts when the
 * run reached the finale with every milestone of the route passed; of several, the one with the
 * higher rating, then the cheaper one.
 *
 * The efficiency threshold (decision 118, plan Э1-16): a run whose efficiency is below it earns
 * `Р = 0` on the result axis — the protocol and the outcome of the run stay as they are, only the
 * grade changes. The threshold is the scenario's `settings.minEfficiency` unless the test resolved
 * another one (step П4, `shared/sim/scoring.resolveSimScoring`). Without an optimum and a recognised
 * route efficiency is not judged, and neither is the threshold.
 *
 * The optimum may come baked (step П4, {@link OptimumView}): the server searches it once per
 * question content and hands it to the package and the web player, so a run is never graded by a
 * search in the participant's browser.
 *
 * Also the two reads of the scenario the question analytics needs (plan Э1-8):
 * {@link mainPathScenes} — the order of the scenes, and {@link actionLabel} — what an action is
 * called and where it leads; and one read of a run (step П6, П6-18): {@link firstActionDelays} — how
 * long the participant looked at a scene before doing anything on it; and {@link offRoute} (П6-19) — where a run left the
 * route it was going by, for the replay.
 *
 * Pure and framework-free.
 */
import { fallsBelow } from "../numeric/tolerance";
import type { FieldValue, Reactions, SimEvent, SimResult } from "./contract";
import { createRun } from "./engine";
import { optimumOf, type Optimum } from "./optimum";
import { applyProtocolInput, replayRun } from "./replay";
import { walkedRoutes } from "./routes";
import { goalShare, penaltyShare, type SimPenalties } from "./scoring";
import type { ScenarioInput } from "./upgrade";
import { playable, type PlayableScenario } from "./variant";

/** The scenario-and-run facts of one run. */
export interface RunAnalysis {
  /** Cost of the accepted actions. */
  cost: number;
  /** Cost of the cheapest way; `null` — none, or the scenario is too large to search. */
  optimum: number | null;
  route: { id: string; title: string; rating: number; cost: number | null } | null;
  /** In [0; 1]; `null` — cannot be judged: no optimum and no route. */
  efficiency: number | null;
  /** Smith's lostness; `null` — no optimum or no scenes entered. */
  lostness: number | null;
  /** The efficiency is below the scenario's `minEfficiency`: the run earns nothing on the result axis. */
  belowThreshold: boolean;
}

/**
 * The optimum of one device view as grading reads it — the costs only, no paths: what the server
 * bakes next to a scenario question (step П4, `shared/sim/grade.bakeOptimum`).
 */
export interface OptimumView {
  /** `C*`: the cheapest declared route; `null` — none could be walked. */
  best: number | null;
  /** Distinct scenes of the cheapest route — the `R` of the lostness index; `null` — no best route. */
  bestScenes: number | null;
  /** `C(r)` by route id; `null` — the route could not be walked (or the search hit its limit). */
  routes: Record<string, number | null>;
}

/** What the caller may decide for the analysis of a run (step П4). */
export interface AnalyzeOptions {
  /** The resolved efficiency threshold; `null` — none; absent — the scenario's `settings.minEfficiency`. */
  threshold?: number | null;
  /** The baked optimum of the device played; absent — searched here. */
  optimum?: OptimumView | null;
}

/** The four axes of the `axes` model, each in [0; 1]. */
export interface SimAxes {
  result: number;
  efficiency: number;
  accuracy: number;
  time: number;
}

/** What the test sets for the axes. */
export interface AxesSettings {
  countPartial: boolean;
  penalties: SimPenalties;
  efficiency: boolean;
  time: boolean;
}

const optima = new WeakMap<PlayableScenario, Optimum>();

/**
 * The optimum of a device view, searched once per view.
 *
 * @param play The scenario as one device plays it.
 */
export function optimumOfView(play: PlayableScenario): Optimum {
  let known = optima.get(play);
  if (!known) {
    known = optimumOf(play);
    optima.set(play, known);
  }
  return known;
}

/**
 * The costs of an optimum search, as {@link OptimumView}.
 *
 * @param optimum The search of one device view.
 */
export function viewOfOptimum(optimum: Optimum): OptimumView {
  const routes: Record<string, number | null> = {};
  for (const r of optimum.routes) routes[r.route] = r.search.status === "found" ? r.search.cost : null;
  return {
    best: optimum.best?.cost ?? null,
    bestScenes: optimum.best ? new Set(optimum.best.scenes).size : null,
    routes,
  };
}

/**
 * Efficiency of a run (v2-design.md section 2.4).
 *
 * Without an optimum and without a recognised route efficiency is not judged — `null`, read as 1 by
 * the axes — even when the scenario rates runs outside its routes (table 2.4, row 4): the rating
 * multiplies the cleanness against the optimum, and there is nothing to multiply.
 *
 * @param cost Cost of the run.
 * @param optimum Cost of the cheapest way; `null` — unknown.
 * @param route The route recognized: its rating and cost; `null` — none.
 * @param otherRouteRating Rating of a run outside the declared routes; absent — judged by the optimum.
 */
export function efficiency(
  cost: number,
  optimum: number | null,
  route: { rating: number; cost: number | null } | null,
  otherRouteRating: number | undefined,
): number | null {
  const cleanness = (best: number | null): number | null =>
    best === null ? null : cost <= 0 ? 1 : Math.min(1, best / cost);
  if (route) return route.rating * (cleanness(route.cost) ?? 1);
  const byOptimum = cleanness(optimum);
  if (byOptimum === null) return null;
  return otherRouteRating !== undefined ? otherRouteRating * byOptimum : byOptimum;
}

/**
 * Smith's lostness `√((N/S − 1)² + (R/N − 1)²)`: S — scenes entered, N — distinct of them, R —
 * scenes on the optimal path. 0 — went straight, the larger the more lost.
 */
export function lostness(result: Pick<SimResult, "events">, optimalScenes: number | null): number | null {
  const entered = result.events.filter((e) => e.type === "enter").map((e) => (e as { scene: string }).scene);
  const s = entered.length;
  const n = new Set(entered).size;
  if (s === 0 || n === 0 || optimalScenes === null) return null;
  return Math.sqrt((n / s - 1) ** 2 + (optimalScenes / n - 1) ** 2);
}

/** The time axis: the norm over the duration, at most 1; no norm — 1. */
export function timeAxis(durationMs: number, normSeconds: number | undefined): number {
  if (!normSeconds || normSeconds <= 0 || durationMs <= 0) return 1;
  return Math.min(1, (normSeconds * 1000) / durationMs);
}

/**
 * The facts of a run.
 *
 * @param scenario The scenario of any version, or a device view.
 * @param result The run — a replayed one, so its events are the engine's.
 * @param options The resolved threshold and the baked optimum, if the caller has them.
 */
export function analyzeRun(
  scenario: ScenarioInput | PlayableScenario,
  result: SimResult,
  options: AnalyzeOptions = {},
): RunAnalysis {
  const play = playable(scenario, result.device);
  const view = options.optimum ?? viewOfOptimum(optimumOfView(play));
  const optimum = view.best;
  const costOf = (id: string): number | null => view.routes[id] ?? null;
  // A route counts only for a run that reached the finale: it is the route's implicit last milestone.
  const reached = result.goal?.end === "final" || result.outcome === "finale";
  const walked = reached && play.routes.length ? walkedRoutes(replayRun(play, result).routes) : [];
  const ranked = walked.sort((a, b) => b.route.rating - a.route.rating
    || (costOf(a.route.id) ?? Infinity) - (costOf(b.route.id) ?? Infinity));
  const taken = ranked[0];
  const route = taken
    ? { id: taken.route.id, title: taken.route.title, rating: taken.route.rating, cost: costOf(taken.route.id) }
    : null;
  const cost = typeof result.cost === "number" ? result.cost : 0;
  const judged = efficiency(cost, optimum, route, play.settings.otherRouteRating);
  const threshold = options.threshold === undefined ? play.settings.minEfficiency : options.threshold;
  return {
    cost,
    optimum,
    route,
    efficiency: judged,
    lostness: lostness(result, view.bestScenes),
    belowThreshold: judged !== null && typeof threshold === "number" && fallsBelow(judged, threshold),
  };
}

/**
 * The four axes of a run under the test's settings.
 *
 * Accuracy leaves the detour and miss penalties out: both already made the run dearer, and the
 * efficiency axis counts them (decision 57). A run below the efficiency threshold earns 0 on the
 * result axis.
 *
 * Every axis is rounded to 0.0001 (П4-6): the package keeps the axes in `cmi.suspend_data` with that
 * precision, and the grade after a reload must equal the grade in the session and on the web.
 */
export function axesOf(result: SimResult, analysis: RunAnalysis, settings: AxesSettings, normSeconds?: number): SimAxes {
  return {
    result: roundAxis(analysis.belowThreshold ? 0 : goalShare(result, settings.countPartial)),
    efficiency: roundAxis(settings.efficiency ? (analysis.efficiency ?? 1) : 1),
    accuracy: roundAxis(Math.max(0, 1 - penaltyShare(result, { ...settings.penalties, detour: 0, miss: 0 }))),
    time: roundAxis(settings.time ? timeAxis(result.durationMs, normSeconds) : 1),
  };
}

/** An axis to 0.0001, inside [0; 1]. */
export function roundAxis(value: number): number {
  return Math.max(0, Math.min(1, Math.round(value * 10_000) / 10_000));
}

/** The share of the price the axes give: their product, in [0; 1]. */
export function axesRatio(axes: SimAxes): number {
  return Math.max(0, Math.min(1, axes.result * axes.efficiency * axes.accuracy * axes.time));
}

// ── Reads of the scenario for the question analytics (plan Э1-8) ────────────────

/** The `goto` targets of a set of reactions, every branch and `otherwise`, in order. */
function gotosOf(reactions: Reactions | undefined): string[] {
  const effects = [...(reactions?.branches ?? []).flatMap((b) => b.effects), ...(reactions?.otherwise ?? [])];
  return effects.flatMap((e) => ("goto" in e ? [e.goto] : []));
}

/**
 * The scenes of the main path, in order: the scenes the best declared route walks through
 * (decision 82). A scenario without a route that reaches the end has no best route; then the
 * scenes reachable from the start by any transition, breadth first — so the analytics still has
 * an order to show.
 *
 * @param play The scenario as one device plays it.
 */
export function mainPathScenes(play: PlayableScenario): string[] {
  const best = optimumOfView(play).best;
  if (best) return [...new Set(best.scenes)];
  const byId = new Map(play.scenes.map((s) => [s.id, s]));
  const order: string[] = [];
  const queue = [play.start];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (order.includes(id) || !byId.has(id)) continue;
    order.push(id);
    const scene = byId.get(id)!;
    queue.push(...gotosOf(scene.onEnter));
    for (const action of [...(scene.zones ?? []), ...(scene.keys ?? [])]) queue.push(...gotosOf(action));
  }
  return order;
}

/** What the analytics names an action of a scene by. */
export interface ActionLabel {
  /** The title of the zone or key binding; `null` — it has none. */
  title: string | null;
  /** The first scene its reactions go to; `null` — none. */
  goto: string | null;
}

/**
 * The title and the transition of an action, for the error rows of the analytics. The name of a
 * foul comes from the result itself (`error` of the event); this gives what the scenario adds.
 *
 * @param play The scenario as one device plays it.
 * @param sceneId The scene the action was taken on.
 * @param actionId The zone or key binding.
 * @returns `null` when the scene has no such action.
 */
export function actionLabel(play: PlayableScenario, sceneId: string, actionId: string): ActionLabel | null {
  const scene = play.scenes.find((s) => s.id === sceneId);
  const action = [...(scene?.zones ?? []), ...(scene?.keys ?? [])].find((a) => a.id === actionId);
  if (!action) return null;
  return { title: action.title ?? null, goto: gotosOf(action)[0] ?? null };
}

// ── Reads of a run for the question analytics (step П6) ─────────────────────────

/**
 * Protocol entries that are the participant's own act on a scene: an action, a refused action, a miss, a
 * value, a keyboard focus step, a menu, an operation, a console line or key, a scroll. A hint, its closing
 * and the ends of the run (goal, «Я закончил», exit, time) are not: the participant still did nothing on
 * the scene itself.
 */
const ACT_TYPES: ReadonlySet<SimEvent["type"]> = new Set<SimEvent["type"]>([
  "action", "blocked", "miss", "value", "focus", "menu", "op", "copy", "command", "answer", "consolekey", "scroll",
]);

/**
 * How long the participant looked at each scene before the first act on it (П6-18): from entering the scene
 * for the first time to the first act of that visit. A first visit without an act gives the scene nothing,
 * so the run does not count for it. A protocol without `enter` entries starts on `start` at 0.
 *
 * @param events The protocol of the run.
 * @param start The start scene of the device played.
 * @returns Delay in ms by scene id.
 */
export function firstActionDelays(events: readonly SimEvent[], start: string): Map<string, number> {
  const out = new Map<string, number>();
  const visited = new Set<string>();
  let current: string | null = null;
  let since = 0;
  /** The scene of the current visit is waiting for its first act. */
  let waiting = false;
  const enter = (scene: string, t: number) => {
    current = scene;
    since = t;
    waiting = !visited.has(scene);
    visited.add(scene);
  };
  if (!events.some((e) => e.type === "enter")) enter(start, 0);
  for (const event of events) {
    if (event.type === "enter") {
      enter(event.scene, event.t);
      continue;
    }
    if (!waiting || current === null || !ACT_TYPES.has(event.type)) continue;
    out.set(current, Math.max(0, event.t - since));
    waiting = false;
  }
  return out;
}


/** Where a run left its route (П6-19). */
export interface OffRoute {
  /** The protocol event that left it. */
  index: number;
  t: number;
  /** The route the run was going by: the one with the most milestones passed. */
  route: { id: string; title: string };
}

/**
 * Step П6 (П6-19): the first action after which the run went by none of the scenario's routes, for the replay's mark
 * «сошёл с маршрута». The route the run was going by is the one it matched longest — the most milestones passed, the
 * first declared of equals. The run left it at the event that dropped it (an arrow or a trap), or, if it was never
 * dropped, at the first action after the last milestone of its unbroken run from the first one — for a run that
 * reached the finale another way: a milestone skipped and the later ones passed still put the departure at the skip.
 * A run that walked a route to the finale, a run that stopped short of the finale without being dropped (it still
 * matched the route when it stopped) and a scenario without routes have no such point.
 *
 * @param scenario The scenario of the question.
 * @param result The run, with its protocol.
 * @returns The point; `null` — none.
 */
export function offRoute(scenario: ScenarioInput | PlayableScenario, result: SimResult): OffRoute | null {
  let play: PlayableScenario;
  try {
    play = playable(scenario, result.device);
  } catch {
    return null;
  }
  const events = Array.isArray(result.events) ? result.events : [];
  if (play.routes.length === 0 || events.length === 0) return null;
  const reached = result.goal?.end === "final" || result.outcome === "finale";
  if (reached && walkedRoutes(replayRun(play, result).routes).length > 0) return null;

  let clock = 0;
  const run = createRun(play, { now: () => clock, judged: false });
  const kind = new Map(play.fields.map((f) => [f.id, f.kind]));
  const valueOf = (field: string, text: string): FieldValue => (kind.get(field) === "check" ? text === "true" : text);
  /**
   * Per route: milestones passed; the unbroken run of them from the first in the route's order and the event that
   * extended it last; the event that dropped it.
   */
  const state = new Map(play.routes.map((r) => [r.id, { passed: 0, prefix: 0, last: -1, out: -1 }]));
  for (const [index, event] of events.entries()) {
    if (run.done()) break;
    clock = Math.max(clock, event.t);
    if (!applyProtocolInput(run, event, valueOf)) break;
    for (const p of run.routes()) {
      const st = state.get(p.route.id);
      if (!st) continue;
      st.passed = Math.max(st.passed, p.passed.length);
      const done = new Set(p.passed);
      let prefix = 0;
      while (prefix < p.route.milestones.length && done.has(p.route.milestones[prefix].id)) prefix += 1;
      if (prefix > st.prefix) {
        st.prefix = prefix;
        st.last = index;
      }
      if (p.out && st.out < 0) st.out = index;
    }
  }
  let best: { id: string; title: string; st: { passed: number; prefix: number; last: number; out: number } } | null = null;
  for (const r of play.routes) {
    const st = state.get(r.id)!;
    if (!best || st.passed > best.st.passed) best = { id: r.id, title: r.title, st };
  }
  if (!best) return null;
  let index = best.st.out;
  if (index < 0) {
    // Never dropped: a run that stopped short of the finale (exit, time) still matched the route when it stopped — the
    // steps between milestones are not milestones, but they do not contradict the route either.
    if (!reached) return null;
    index = events.findIndex((e, i) => i > best!.st.last && (e.type === "action" || e.type === "command"));
  }
  if (index < 0) return null;
  return { index, t: events[index].t, route: { id: best.id, title: best.title } };
}
