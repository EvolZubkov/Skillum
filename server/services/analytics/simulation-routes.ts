/**
 * @module server/services/analytics/simulation-routes
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 3, П6-5; wireframe state 2.1): the «Маршруты» tab of a
 * scenario question — which declared route the runs took and how cleanly, and the most frequent paths by scenes.
 *
 * Both blocks read only runs with a protocol: a run loaded from an LMS report export has none.
 *
 *   - «Маршруты»: a row per declared route — its rating, the share of runs, the median efficiency, the median cost of
 *     the run against the cost of the route and the median time; then «Вне маршрутов» (reached the finale, but not by
 *     every milestone of one route; the cost against the optimum) and «Не дошли до финала». The route of a run is
 *     recognised by `analyzeRun`, the same function grading uses.
 *   - «Потоки»: the scenes of a run in order, a repeat of one scene in a row folded into «×3», a visit where an action
 *     was chosen from a menu named «+ меню «…»» — the button and the menu routes pass the same scenes. The ten most
 *     frequent paths with their end (the route, «Вне маршрутов» or the outcome), the rest — one «Другие пути» row. A
 *     stage narrows every chain to the scenes of that stage; a run without a scene of the stage is not in it.
 *
 * Pure: the scenario and the facts in, the view out. A Sankey diagram is not used: the design system has none, and a
 * library would be a new dependency; chains with a share read as well on the number of paths a real scenario gives.
 */
import type { Outcome, SimEvent, SimResult } from "@shared/sim/contract";
import type { ScenarioInput } from "@shared/sim/upgrade";
import { analyzeRun } from "@shared/sim/analysis";
import type { BakedOptimum } from "@shared/sim/grade";
import { playable, type PlayableScenario } from "@shared/sim/variant";
import { OUTCOME_LABEL, readSimRun, type SimFact } from "./simulation-stats";

/** How many paths «Потоки» shows before «Другие пути». */
export const FLOWS_MAX = 10;

/** A row of «Маршруты». */
export interface RouteRow {
  id: string;
  title: string;
  /** П6-4: the device of the route — only when the cut has several devices. */
  device: string | null;
  rating: number;
  /** Position of the route in the scenario: the colour of its mark, as in the editor. */
  index: number;
  runs: number;
  efficiency: number | null;
  /** Median cost of the runs on the route. */
  cost: number | null;
  /** Cost of the route itself `C(r)`; `null` — could not be walked. */
  routeCost: number | null;
  durationMs: number | null;
}

/** A step of a path: the scene (with the menu used in it) and how many times in a row. */
export interface FlowStep {
  title: string;
  repeat: number;
  /** Runs (of the stage) whose path begins with the steps up to this one. */
  prefixRuns: number;
}

/** A path of «Потоки». */
export interface FlowPath {
  steps: FlowStep[];
  runs: number;
  /** How the runs of the path ended. */
  end: { kind: "route"; title: string; index: number } | { kind: "off" } | { kind: "outcome"; outcome: Outcome; label: string };
}

/** «Потоки» of one stage (or of the whole run). */
export interface FlowsView {
  /** Runs with at least one scene of the stage. */
  runs: number;
  paths: FlowPath[];
  /** The paths past {@link FLOWS_MAX}: how many, their runs and the largest share among them. */
  others: { paths: number; runs: number; maxShare: number } | null;
}

/** The «Маршруты» tab. */
export interface SimulationRoutesView {
  runs: number;
  withProtocol: number;
  /** Declared routes; empty — the scenario has none, and the block is not shown. */
  routes: RouteRow[];
  offRoutes: { runs: number; efficiency: number | null; cost: number | null; optimum: number | null; durationMs: number | null };
  unfinished: { runs: number; durationMs: number | null };
  stages: Array<{ id: string; title: string }>;
  /** By stage id; `""` — every scene. */
  flows: Record<string, FlowsView>;
}

/** Options of the tab, as for the summary (П6-4, П6-3). */
export interface SimulationRoutesOptions {
  device?: string | null;
  optimum?: BakedOptimum | null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = (sorted.length - 1) / 2;
  return (sorted[Math.floor(mid)] + sorted[Math.ceil(mid)]) / 2;
}

/** A visit of a scene: its id and the menu an action was chosen from in it. */
interface Visit {
  scene: string;
  menu: string | null;
}

/**
 * The visits of a run in order: every `enter`, a protocol without one starting on `start`.
 *
 * @param events The protocol.
 * @param start The start scene of the device played.
 */
function visitsOf(events: readonly SimEvent[], start: string): Visit[] {
  const visits: Visit[] = [];
  if (!events.some((e) => e.type === "enter")) visits.push({ scene: start, menu: null });
  for (const e of events) {
    if (e.type === "enter") visits.push({ scene: e.scene, menu: null });
    else if (e.type === "action" && e.menu && visits.length > 0 && visits[visits.length - 1].menu === null) visits[visits.length - 1].menu = e.menu;
  }
  return visits;
}

/**
 * The «Маршруты» tab of a scenario question.
 *
 * @param input The scenario of the question.
 * @param facts The answers of the page's selection.
 * @param options The device of the cut and the baked optimum.
 */
export function buildSimulationRoutes(input: ScenarioInput, facts: readonly SimFact[], options: SimulationRoutesOptions = {}): SimulationRoutesView {
  const known = input.variants.map((v) => v.id);
  const device = options.device && known.includes(options.device) ? options.device : null;
  const views: PlayableScenario[] = (device === null ? known : [device]).map((id) => playable(input, id));
  const playOf = (id: string | null): PlayableScenario => views.find((v) => v.deviceId === id) ?? views[0];

  // Declared routes of the devices in the cut, by id, in the order of the first device that has them. With several
  // devices in the cut a route carries its device: two devices have routes of the same name (П6-4), and the colour
  // is the route's position in its own device, as in the editor.
  const declared: Array<{ id: string; title: string; rating: number; index: number; device: string | null }> = [];
  for (const view of views) {
    view.routes.forEach((r, index) => {
      if (declared.some((d) => d.id === r.id)) return;
      const deviceTitle = views.length > 1 ? input.variants.find((v) => v.id === view.deviceId)?.title ?? view.deviceId : null;
      declared.push({ id: r.id, title: r.title, rating: r.rating, index, device: deviceTitle });
    });
  }

  const all = facts
    .map((fact) => ({ fact, run: readSimRun(fact.answer) }))
    .filter((x) => x.run !== null && (device === null || x.run.device === device));
  const withProtocol = all.filter((x) => x.run!.events !== null);

  const byRoute = new Map<string, { efficiency: number[]; cost: number[]; duration: number[]; routeCost: number | null }>();
  const off = { efficiency: [] as number[], cost: [] as number[], duration: [] as number[], optimum: [] as number[] };
  const unfinishedDuration: number[] = [];
  let unfinished = 0;
  /** Per run: its visits, the device view and how it ended — for «Потоки». */
  const flowRuns: Array<{ visits: Visit[]; play: PlayableScenario; end: FlowPath["end"] }> = [];

  for (const { fact, run } of withProtocol) {
    const events = run!.events!;
    const result = { ...(fact.answer as SimResult), events };
    const play = playOf(run!.device);
    const duration = run!.durationMs ?? fact.latencyMs;
    const reached = result.goal?.end === "final" || result.outcome === "finale";
    let end: FlowPath["end"] = { kind: "outcome", outcome: run!.outcome, label: OUTCOME_LABEL[run!.outcome] };
    try {
      const analysis = analyzeRun(input, result, run!.device && options.optimum?.[run!.device] ? { optimum: options.optimum[run!.device] } : {});
      if (reached && analysis.route) {
        const entry = byRoute.get(analysis.route.id) ?? { efficiency: [], cost: [], duration: [], routeCost: analysis.route.cost };
        if (analysis.efficiency !== null) entry.efficiency.push(analysis.efficiency);
        entry.cost.push(analysis.cost);
        if (duration) entry.duration.push(duration);
        byRoute.set(analysis.route.id, entry);
        const index = declared.find((d) => d.id === analysis.route!.id)?.index ?? -1;
        end = { kind: "route", title: analysis.route.title, index };
      } else if (reached) {
        if (analysis.efficiency !== null) off.efficiency.push(analysis.efficiency);
        off.cost.push(analysis.cost);
        if (analysis.optimum !== null) off.optimum.push(analysis.optimum);
        if (duration) off.duration.push(duration);
        // A device without routes: no run is «off» them — its path ends with the outcome.
        if (play.routes.length > 0) end = { kind: "off" };
      }
    } catch {
      // A run of a device the scenario no longer has: it counts by its outcome only.
    }
    if (!reached) {
      unfinished += 1;
      if (duration) unfinishedDuration.push(duration);
    }
    flowRuns.push({ visits: visitsOf(events, play.start), play, end });
  }

  const stages = views[0]?.stages.map((s) => ({ id: s.id, title: s.title })) ?? [];
  const flows: Record<string, FlowsView> = { "": flowsOf(flowRuns, null) };
  for (const stage of stages) flows[stage.id] = flowsOf(flowRuns, stage.id);

  return {
    runs: all.length,
    withProtocol: withProtocol.length,
    routes: declared.map((d) => {
      const entry = byRoute.get(d.id);
      return {
        id: d.id,
        title: d.title,
        device: d.device,
        rating: d.rating,
        index: d.index,
        runs: entry ? entry.cost.length : 0,
        efficiency: median(entry?.efficiency ?? []),
        cost: median(entry?.cost ?? []),
        routeCost: entry?.routeCost ?? views.map((v) => options.optimum?.[v.deviceId]?.routes[d.id]).find((c) => typeof c === "number") ?? null,
        durationMs: median(entry?.duration ?? []),
      };
    }),
    offRoutes: {
      runs: off.cost.length,
      efficiency: median(off.efficiency),
      cost: median(off.cost),
      optimum: median(off.optimum),
      durationMs: median(off.duration),
    },
    unfinished: { runs: unfinished, durationMs: median(unfinishedDuration) },
    stages,
    flows,
  };
}

/**
 * «Потоки» of one stage.
 *
 * @param runs The runs with their visits.
 * @param stage The stage; `null` — every scene.
 */
function flowsOf(runs: ReadonlyArray<{ visits: Visit[]; play: PlayableScenario; end: FlowPath["end"] }>, stage: string | null): FlowsView {
  const groups = new Map<string, { labels: string[]; repeats: number[]; end: FlowPath["end"]; runs: number }>();
  const prefixes = new Map<string, number>();
  let counted = 0;
  for (const run of runs) {
    const sceneById = new Map(run.play.scenes.map((s) => [s.id, s]));
    const menuTitle = (id: string) => run.play.menus.find((m) => m.id === id)?.title ?? id;
    const labels: string[] = [];
    const repeats: number[] = [];
    for (const visit of run.visits) {
      const scene = sceneById.get(visit.scene);
      if (stage !== null && scene?.stage !== stage) continue;
      const label = `${scene?.title ?? visit.scene}${visit.menu ? ` + меню «${menuTitle(visit.menu)}»` : ""}`;
      if (labels.length > 0 && labels[labels.length - 1] === label) repeats[repeats.length - 1] += 1;
      else {
        labels.push(label);
        repeats.push(1);
      }
    }
    if (labels.length === 0) continue;
    counted += 1;
    const steps = labels.map((l, i) => (repeats[i] > 1 ? `${l} ×${repeats[i]}` : l));
    for (let i = 1; i <= steps.length; i++) {
      const prefix = steps.slice(0, i).join("\u0001");
      prefixes.set(prefix, (prefixes.get(prefix) ?? 0) + 1);
    }
    const endKey = run.end.kind === "route" ? `r:${run.end.title}` : run.end.kind === "off" ? "off" : `o:${run.end.outcome}`;
    const key = `${steps.join("\u0001")}\u0002${endKey}`;
    const group = groups.get(key) ?? { labels, repeats, end: run.end, runs: 0 };
    group.runs += 1;
    groups.set(key, group);
  }
  const sorted = [...groups.values()].sort((a, b) => b.runs - a.runs);
  const paths: FlowPath[] = sorted.slice(0, FLOWS_MAX).map((g) => {
    const steps = g.labels.map((l, i) => (g.repeats[i] > 1 ? `${l} ×${g.repeats[i]}` : l));
    return {
      steps: g.labels.map((title, i) => ({ title, repeat: g.repeats[i], prefixRuns: prefixes.get(steps.slice(0, i + 1).join("\u0001")) ?? 0 })),
      runs: g.runs,
      end: g.end,
    };
  });
  const rest = sorted.slice(FLOWS_MAX);
  return {
    runs: counted,
    paths,
    others: rest.length > 0
      ? { paths: rest.length, runs: rest.reduce((sum, g) => sum + g.runs, 0), maxShare: counted > 0 ? rest[0].runs / counted : 0 }
      : null,
  };
}
