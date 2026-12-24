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
 * The efficiency threshold `settings.minEfficiency` (decision 118, plan Э1-16): a run whose
 * efficiency is below it earns `Р = 0` on the result axis — the protocol and the outcome of the run
 * stay as they are, only the grade changes. Without an optimum and a recognised route efficiency
 * is not judged, and neither is the threshold.
 *
 * Also the two reads of the scenario the question analytics needs (plan Э1-8):
 * {@link mainPathScenes} — the order of the scenes, and {@link actionLabel} — what an action is
 * called and where it leads.
 *
 * Pure and framework-free.
 */
import type { Reactions, SimResult } from "./contract";
import { optimumOf, type Optimum } from "./optimum";
import { replayRun } from "./replay";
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
 * Efficiency of a run (v2-design.md section 2.4).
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
  if (otherRouteRating !== undefined) return otherRouteRating * (byOptimum ?? 1);
  return byOptimum;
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
 */
export function analyzeRun(scenario: ScenarioInput | PlayableScenario, result: SimResult): RunAnalysis {
  const play = playable(scenario, result.device);
  const { routes, best } = optimumOfView(play);
  const optimum = best?.cost ?? null;
  const costOf = (id: string): number | null => {
    const search = routes.find((r) => r.route === id)?.search;
    return search?.status === "found" ? search.cost : null;
  };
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
  const threshold = play.settings.minEfficiency;
  return {
    cost,
    optimum,
    route,
    efficiency: judged,
    lostness: lostness(result, best ? new Set(best.scenes).size : null),
    belowThreshold: judged !== null && typeof threshold === "number" && judged < threshold,
  };
}

/**
 * The four axes of a run under the test's settings.
 *
 * Accuracy leaves the detour and miss penalties out: both already made the run dearer, and the
 * efficiency axis counts them (decision 57). A run below the efficiency threshold earns 0 on the
 * result axis.
 */
export function axesOf(result: SimResult, analysis: RunAnalysis, settings: AxesSettings, normSeconds?: number): SimAxes {
  return {
    result: analysis.belowThreshold ? 0 : goalShare(result, settings.countPartial),
    efficiency: settings.efficiency ? (analysis.efficiency ?? 1) : 1,
    accuracy: Math.max(0, 1 - penaltyShare(result, { ...settings.penalties, detour: 0, miss: 0 })),
    time: settings.time ? timeAxis(result.durationMs, normSeconds) : 1,
  };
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
