/**
 * @module server/services/analytics/simulation-map
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 4; wireframe states 2.2 — 2.10): the «Карта» tab of a scenario
 * question — what the participants did on a state of a scene, by the trace and the protocol.
 *
 * The rail is «Этап → сцена → состояние»: a state is a scene with the set of elements visible on it, as the trace writes
 * it (`state`); each state counts the runs with a trace that were in it. Two devices in the cut — each device's scenes are
 * a group of their own: the scenes of different devices are different pictures (card 2.2).
 *
 * The layers of the chosen state (П6-2):
 *
 *   - «Клики» — clicks of the trace as a density grid of {@link HEAT_CELL} scene pixels, the share that hit a zone or a
 *     field, and the series: {@link SERIES_MIN} or more clicks within {@link SERIES_RADIUS} pixels with pauses under
 *     {@link SERIES_GAP_MS} (П6-18; a double click is two clicks, not a series).
 *   - «Движение» — pointer movement as a density grid, the median time the pointer moved on the scene and the target it
 *     spent most of it over.
 *   - «Ввод» — per field the scenario checks, the share of runs that left the scene with a wrong value in it and the most
 *     frequent such value; how it was entered (П6-21). From the protocol, so runs without a trace count too. A console
 *     of the scene — its tables (П6-20, `simulation-map-console.ts`).
 *   - «Навигация» — transitions between the elements of the scene: by the keyboard from the focus steps of the protocol,
 *     by the pointer from the trace's `focus` right after a button press, actions from the protocol (П6-13); the order
 *     most runs took against the scene's focus order; keys pressed on the scene; the trajectories of the last runs.
 *   - «Промахи» — the existing miss map; it lives in the summary's data (`simulation-stats.ts`), not here.
 *
 * A scrolling element of the state (step 10) gets its unrolled panorama (П6-14): clicks and movement inside its frame are
 * moved into panorama pixels by the trace's `scroll` events, and «докрутили до» marks tell the share of runs that saw a
 * depth.
 *
 * At most {@link MAP_RUNS_LIMIT} runs with a trace are read — the last ones; the route picks them and says so (П6-8).
 * Pure: the scenario, the facts and their traces in, the view out.
 */
import type { Box, ConsoleCommand, Outcome, Scene, SceneElement, SimEvent } from "@shared/sim/contract";
import type { ScenarioInput } from "@shared/sim/upgrade";
import { playable, type PlayableScenario } from "@shared/sim/variant";
import { boundsOf, contains, type ZoneShape } from "@shared/sim/geometry";
import { clampScroll, elementTitle, frameLength, isScrolling, maxScroll, panoramaLength, panoramaOf, seenTiles, toPanorama, type ScrollingElement } from "@shared/sim/scroll";
import type { ScrollVia } from "@shared/sim/contract";
import { mainPathScenes } from "@shared/sim/analysis";
import type { ReadTrace } from "@shared/sim/trace-read";
import { TRACE_MOD } from "@shared/sim/trace-codec";
import { OUTCOME_LABEL, readSimRun, valueText, type SimFact } from "./simulation-stats";
import { consoleView, type ConsoleView } from "./simulation-map-console";

/** The most runs with a trace the map reads (П6-8). */
export const MAP_RUNS_LIMIT = 500;
/** The cell of a density grid, scene pixels (П6-8). */
export const HEAT_CELL = 8;
/** A click series: this many clicks or more… (П6-18) */
export const SERIES_MIN = 3;
/** …within this radius of the first, scene pixels… */
export const SERIES_RADIUS = 16;
/** …each after a pause shorter than this, ms. */
export const SERIES_GAP_MS = 1000;
/** A transition rarer than this share of the scene's runs is not drawn, only listed (П6-13). */
export const NAV_DRAW_MIN = 0.02;
/** A focus-order field passed idle or bypassed by this share of the scene's runs is a mismatch (П6-13). */
export const MISMATCH_SHARE = 0.2;
/** The most trajectories drawn (card 2.6). */
export const TRACKS_MAX = 50;
/** A trace `focus` this soon after a button press is a pointer transition. */
const POINTER_FOCUS_MS = 500;
/** A pause in movement longer than this does not count as time the pointer moved. */
const MOVE_GAP_MS = 1000;
/** Points of a trajectory after thinning. */
const TRACK_POINTS = 300;
/** An Enter with no protocol event this soon did nothing. */
const ENTER_ACTION_MS = 300;

/** A density grid: non-empty cells `[column, row, count]`. */
export interface HeatGrid {
  cell: number;
  cols: number;
  rows: number;
  cells: Array<[number, number, number]>;
  max: number;
}

/** An image of a state, in scene pixels; `crop` — what the frame of a scrolling element cuts off. */
export interface MapImage {
  file: string;
  x: number;
  y: number;
  w: number;
  h: number;
  crop?: { top: number; right: number; bottom: number; left: number };
}

/** A zone or a field of the state with its clicks. */
export interface MapTarget {
  /** `zone:<id>`, `field:<id>`, `console:<id>`. */
  id: string;
  title: string;
  kind: "zone" | "field" | "console";
  x: number;
  y: number;
  w: number;
  h: number;
  clicks: number;
  /** Runs that clicked it. */
  runs: number;
}

/** A state in the rail. */
export interface MapStateItem {
  key: string;
  sceneId: string;
  title: string;
  /** How the state differs from the scene at entry; `null` — the scene at entry. */
  stateLabel: string | null;
  /** The rail group: the stage, with the device when the cut has several. */
  group: string;
  /** Runs with a trace that were in the state. */
  runs: number;
}

/** A field of the «Ввод» layer. */
export interface InputField {
  id: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The scenario checks its value. */
  checked: boolean;
  /** Runs (with a protocol) that were on the scene. */
  runs: number;
  /** Of them, runs that left the scene with a wrong value in the field. */
  wrongRuns: number;
  /** The most frequent wrong value left; `null` — none. */
  topWrong: string | null;
  /** How the value was entered: shares of the runs that entered one. */
  via: { typed: number; pasted: number; chosen: number } | null;
}

/** A transition of «Навигация». */
export interface NavTransition {
  from: string;
  to: string;
  fromTitle: string;
  toTitle: string;
  via: "pointer" | "tab" | "arrows";
  runs: number;
  /** Ends on the scene, scene pixels: the centres of the targets. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** A Tab into a field filled in advance whose value was not changed. */
  idle: boolean;
}

/** A trajectory of a run (card 2.6). */
export interface MapTrack {
  run: string;
  who: string;
  outcome: Outcome;
  outcomeLabel: string;
  /** The action the run left the scene by; `null` — none known. */
  leftBy: string | null;
  /** When the run entered the state, ms since its start: the replay opens there. */
  at: number;
  points: Array<[number, number]>;
}

/** «Навигация» of the scene. */
export interface NavView {
  /** Runs with a protocol that were on the scene. */
  runs: number;
  /** Of them, runs with a trace: pointer transitions are known only for them. */
  traced: number;
  transitions: NavTransition[];
  total: number;
  keyboardShare: number | null;
  order: {
    majority: Array<{ id: string; title: string }>;
    scenario: Array<{ id: string; title: string }>;
    mismatch: { title: string; idleShare: number; bypassShare: number } | null;
  };
  keys: Array<{ keys: string; runs: number; idleRuns: number | null; earlyRuns: number | null }>;
  tracks: MapTrack[];
}

/** The unrolled panorama of a scrolling element of the state (П6-14). */
export interface ScrollView {
  id: string;
  title: string;
  axis: "y" | "x";
  frame: Box;
  /** The panorama: its tiles laid end to end, panorama pixels. */
  tiles: Array<{ file: string; offset: number; w: number; h: number }>;
  w: number;
  h: number;
  /** Where the frame stands at first. */
  start: number;
  frameLength: number;
  clicks: HeatGrid;
  move: HeatGrid;
  totalClicks: number;
  /** The zones of the panorama with the clicks on them, most clicked first. */
  targets: Array<{ id: string; title: string; start: number; end: number; clicks: number }>;
  /** Runs in the state; runs that scrolled. */
  runs: number;
  scrolledRuns: number;
  /** The depth each run saw, panorama pixels along the axis, sorted. */
  depths: number[];
  /** Zones of the panorama below the deepest point seen by any run. */
  rowsBelow: number;
  via: Record<ScrollVia, number>;
}

/** The chosen state. */
export interface MapDetail {
  key: string;
  sceneId: string;
  title: string;
  stateLabel: string | null;
  stage: { w: number; h: number };
  images: MapImage[];
  targets: MapTarget[];
  /** Runs with a trace in the state. */
  runs: number;
  clicks: { grid: HeatGrid; total: number; onTargets: number; series: Array<{ x: number; y: number; runs: number }>; seriesTotal: number };
  move: { grid: HeatGrid; runs: number; medianMs: number | null; top: { title: string; kind: MapTarget["kind"]; share: number } | null };
  input: { fields: InputField[]; consoles: ConsoleView[] };
  nav: NavView;
  scroll: ScrollView[];
}

/** The «Карта» tab. */
export interface SimulationMapView {
  runs: number;
  withProtocol: number;
  /** Runs with a trace in the selection; the map reads at most {@link MAP_RUNS_LIMIT} of them. */
  traced: number;
  read: number;
  /** Runs without a trace: from a package built before trace recording, from an LMS export, deleted by the term. */
  /** `notRecorded` — web attempts without a trace (taken before the trace, or the recording did not arrive). */
  noTrace: { fromPackage: number; fromLms: number; expired: number; notRecorded: number };
  states: MapStateItem[];
  detail: MapDetail | null;
}

/** A fact as the map reads it. */
export type MapFact = SimFact & {
  /** The trace; `null` — none read (none stored, or past the limit). */
  trace: ReadTrace | null;
  /** `expired` — the run is older than the test's retention term and has no chunks. */
  traceState?: "recorded" | "expired" | "none";
  /** The participant as the attempts list shows it. */
  who?: string;
  /** The run key, for the replay link. */
  run?: string;
};

/** Options of the tab. */
export interface SimulationMapOptions {
  device?: string | null;
  /** The chosen state key; absent or unknown — the scene with the most runs with misses. */
  state?: string | null;
  /** Runs with a trace in the selection, when more were stored than read. */
  tracedTotal?: number;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = (sorted.length - 1) / 2;
  return (sorted[Math.floor(mid)] + sorted[Math.ceil(mid)]) / 2;
}

/** An accumulating density grid. */
class Grid {
  private readonly cells = new Map<number, number>();
  constructor(readonly w: number, readonly h: number) {}
  add(x: number, y: number): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const key = Math.floor(y / HEAT_CELL) * 100_000 + Math.floor(x / HEAT_CELL);
    this.cells.set(key, (this.cells.get(key) ?? 0) + 1);
  }
  view(): HeatGrid {
    const cells: Array<[number, number, number]> = [...this.cells.entries()].map(([key, n]) => [key % 100_000, Math.floor(key / 100_000), n]);
    return { cell: HEAT_CELL, cols: Math.ceil(this.w / HEAT_CELL), rows: Math.ceil(this.h / HEAT_CELL), cells, max: cells.reduce((m, c) => Math.max(m, c[2]), 0) };
  }
}

/** The state key of the trace: visible element ids, sorted, comma-joined. */
function visibleKey(ids: readonly string[]): string {
  return [...ids].sort().join(",");
}

/** A key combination as scene bindings write it: `Ctrl+S`, `Enter`. */
function comboOf(code: string, key: string, mods: number): string {
  const name = code.startsWith("Key") ? code.slice(3) : code.startsWith("Digit") ? code.slice(5) : code === "NumpadEnter" ? "Enter" : key.length === 1 ? key.toUpperCase() : code || key;
  const parts = [
    ...(mods & TRACE_MOD.ctrl ? ["Ctrl"] : []),
    ...(mods & TRACE_MOD.alt ? ["Alt"] : []),
    ...(mods & TRACE_MOD.shift ? ["Shift"] : []),
    ...(mods & TRACE_MOD.meta ? ["Meta"] : []),
  ];
  return [...parts, name].join("+");
}

/** The series of clicks of one run in a state (П6-18): their first points. */
function seriesOf(clicks: ReadonlyArray<{ t: number; x: number; y: number }>): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  let i = 0;
  while (i < clicks.length) {
    const first = clicks[i];
    let j = i + 1;
    while (j < clicks.length && clicks[j].t - clicks[j - 1].t < SERIES_GAP_MS && Math.hypot(clicks[j].x - first.x, clicks[j].y - first.y) <= SERIES_RADIUS) j += 1;
    if (j - i >= SERIES_MIN) out.push({ x: first.x, y: first.y });
    i = j;
  }
  return out;
}

/** Thin a polyline to at most `max` points, keeping the ends. */
function thin(points: Array<[number, number]>, max: number): Array<[number, number]> {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]);
}

/** What a scene offers the map: its targets, its fields and consoles, its scrolling elements. */
interface SceneGeometry {
  scene: Scene;
  play: PlayableScenario;
  targets: Array<MapTarget & { shape: ZoneShape; element?: string; in?: string }>;
  scrolling: Map<string, { el: ScrollingElement; max: number; start: number }>;
}

function geometryOf(play: PlayableScenario, scene: Scene): SceneGeometry {
  const media = new Map(play.media.map((m) => [m.id, m]));
  const fieldDefs = new Map(play.fields.map((f) => [f.id, f]));
  const consoleDefs = new Map(play.consoles.map((c) => [c.id, c]));
  const targets: SceneGeometry["targets"] = [];
  for (const z of scene.zones ?? []) {
    if (z.hidden || z.copyText !== undefined) continue;
    const b = boundsOf(z);
    targets.push({ id: `zone:${z.id}`, title: z.title ?? z.id, kind: "zone", ...b, clicks: 0, runs: 0, shape: z, ...(z.element ? { element: z.element } : {}), ...(z.in ? { in: z.in } : {}) });
  }
  for (const f of scene.fields ?? []) {
    if (f.hidden || f.x === undefined || f.y === undefined || f.w === undefined || f.h === undefined) continue;
    const box = { x: f.x, y: f.y, w: f.w, h: f.h };
    targets.push({ id: `field:${f.field}`, title: fieldDefs.get(f.field)?.title ?? f.field, kind: "field", ...box, clicks: 0, runs: 0, shape: box, ...(f.element ? { element: f.element } : {}) });
  }
  for (const c of scene.consoles ?? []) {
    if (c.hidden) continue;
    const box = { x: c.x, y: c.y, w: c.w, h: c.h };
    targets.push({ id: `console:${c.console}`, title: consoleDefs.get(c.console)?.title ?? c.console, kind: "console", ...box, clicks: 0, runs: 0, shape: box, ...(c.element ? { element: c.element } : {}) });
  }
  const scrolling = new Map<string, { el: ScrollingElement; max: number; start: number }>();
  for (const el of scene.elements ?? []) {
    if (!isScrolling(el)) continue;
    const pano = panoramaOf(el, media);
    if (!pano) continue;
    const max = maxScroll(el, pano);
    scrolling.set(el.id, { el, max, start: clampScroll(el.start ?? 0, max) });
  }
  return { scene, play, targets, scrolling };
}

/**
 * The «Карта» tab of a scenario question.
 *
 * @param input The scenario of the question.
 * @param facts The answers of the page's selection, the traces of the last runs read into them.
 * @param options The device of the cut, the chosen state and how many traces were stored.
 */
export function buildSimulationMap(input: ScenarioInput, facts: readonly MapFact[], options: SimulationMapOptions = {}): SimulationMapView {
  const known = input.variants.map((v) => v.id);
  const device = options.device && known.includes(options.device) ? options.device : null;
  const views = (device === null ? known : [device]).map((id) => playable(input, id));
  const viewOf = (id: string | null | undefined) => views.find((v) => v.deviceId === id) ?? views[0];
  const several = views.length > 1;

  const all = facts
    .map((fact) => ({ fact, run: readSimRun(fact.answer) }))
    .filter((x) => x.run !== null && (device === null || x.run.device === device))
    .map((x) => ({ fact: x.fact, run: x.run!, play: viewOf(x.run!.device ?? x.fact.trace?.head?.device) }));
  const traced = all.filter((x) => x.fact.trace !== null && x.fact.trace.events.length > 0);
  const noTrace = { fromPackage: 0, fromLms: 0, expired: 0, notRecorded: 0 };
  for (const x of all) {
    if (x.fact.trace !== null || x.fact.traceState === "recorded") continue;
    if (x.run.events === null) noTrace.fromLms += 1;
    else if (x.fact.traceState === "expired") noTrace.expired += 1;
    // A web attempt always records a trace: one without it was taken before the trace was written, or its recording
    // never reached the server. A package run without a trace — a package built before the trace.
    else if (x.fact.run?.startsWith("a:")) noTrace.notRecorded += 1;
    else noTrace.fromPackage += 1;
  }

  // ── The rail ──
  const stateRuns = new Map<string, Set<number>>();
  traced.forEach((x, index) => {
    for (const e of x.fact.trace!.events) {
      if (e.scene === null || e.state === null) continue;
      const key = `${x.play.deviceId}|${e.scene}|${e.state}`;
      const set = stateRuns.get(key) ?? new Set<number>();
      set.add(index);
      stateRuns.set(key, set);
    }
  });
  const states: MapStateItem[] = [];
  for (const play of views) {
    const byId = new Map(play.scenes.map((s) => [s.id, s]));
    const stageTitle = new Map(play.stages.map((s) => [s.id, s.title]));
    const path = mainPathScenes(play);
    const visited = new Set([...stateRuns.keys()].filter((k) => k.startsWith(`${play.deviceId}|`)).map((k) => k.split("|")[1]));
    // A scene off the main path joins its stage's group instead of repeating the group header at the end.
    const stageIndex = new Map(play.stages.map((s, i) => [s.id, i]));
    const rank = (id: string) => stageIndex.get(byId.get(id)?.stage ?? "") ?? play.stages.length;
    const order = [...path, ...play.scenes.map((s) => s.id).filter((id) => !path.includes(id) && visited.has(id))]
      .map((id, i) => ({ id, i }))
      .sort((a, b) => rank(a.id) - rank(b.id) || a.i - b.i)
      .map((x) => x.id);
    for (const id of order) {
      const scene = byId.get(id);
      if (!scene) continue;
      const entry = visibleKey((scene.elements ?? []).filter((el) => !el.hidden).map((el) => el.id));
      const group = [several ? input.variants.find((v) => v.id === play.deviceId)?.title ?? play.deviceId : null, scene.stage ? stageTitle.get(scene.stage) ?? scene.stage : "Вне этапов"]
        .filter(Boolean).join(" · ");
      const keyOf = (visible: string) => `${play.deviceId}|${id}|${visible}`;
      const others = [...stateRuns.entries()]
        .filter(([k]) => k.startsWith(`${play.deviceId}|${id}|`) && k !== keyOf(entry))
        .sort((a, b) => b[1].size - a[1].size);
      states.push({ key: keyOf(entry), sceneId: id, title: scene.title ?? id, stateLabel: null, group, runs: stateRuns.get(keyOf(entry))?.size ?? 0 });
      for (const [k, set] of others) {
        const visible = k.split("|")[2].split(",").filter(Boolean);
        states.push({ key: k, sceneId: id, title: scene.title ?? id, stateLabel: stateLabel(play, scene, visible), group, runs: set.size });
      }
    }
  }
  // The chosen state: asked for, else the entry of the scene where most runs missed.
  let chosen = states.find((s) => s.key === options.state) ?? null;
  if (!chosen) {
    const missRuns = new Map<string, number>();
    for (const x of all) {
      if (!x.run.events) continue;
      for (const scene of new Set(x.run.events.filter((e) => e.type === "miss").map((e) => (e as { scene: string }).scene))) {
        const key = `${x.play.deviceId}|${scene}`;
        missRuns.set(key, (missRuns.get(key) ?? 0) + 1);
      }
    }
    const top = [...missRuns.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    chosen = states.find((s) => s.stateLabel === null && top !== undefined && `${s.key.split("|")[0]}|${s.sceneId}` === top)
      ?? [...states].sort((a, b) => b.runs - a.runs)[0] ?? null;
  }

  return {
    runs: all.length,
    withProtocol: all.filter((x) => x.run.events !== null).length,
    traced: Math.max(options.tracedTotal ?? 0, traced.length),
    read: traced.length,
    noTrace,
    states,
    detail: chosen ? detailOf(chosen, views, all, traced) : null,
  };
}

/** «+ «Ошибка сохранения»», «без «Список»»: how a state differs from the scene at entry. */
function stateLabel(play: PlayableScenario, scene: Scene, visible: readonly string[]): string | null {
  const media = new Map(play.media.map((m) => [m.id, m]));
  const initial = (scene.elements ?? []).filter((el) => !el.hidden).map((el) => el.id);
  const title = (el: SceneElement) => elementTitle(el, media);
  // Two elements of one image (a highlight of the first row and of the second) would read as one state: such a name
  // takes the element's number among the elements of that image, in the order of the scene.
  const name = (id: string) => {
    const el = (scene.elements ?? []).find((e) => e.id === id);
    if (!el) return id;
    const same = (scene.elements ?? []).filter((e) => title(e) === title(el));
    return same.length > 1 ? `${title(el)} ${same.indexOf(el) + 1}` : title(el);
  };
  const parts = [
    ...visible.filter((v) => !initial.includes(v)).map((v) => `+ «${name(v)}»`),
    ...initial.filter((v) => !visible.includes(v)).map((v) => `без «${name(v)}»`),
  ];
  return parts.length > 0 ? parts.join(" ") : null;
}

type RunEntry = { fact: MapFact; run: NonNullable<ReturnType<typeof readSimRun>>; play: PlayableScenario };

/**
 * The layers of the chosen state.
 *
 * @param item The state in the rail.
 * @param views The device views of the cut.
 * @param all Every run of the cut.
 * @param traced The runs with a trace read.
 */
function detailOf(item: MapStateItem, views: readonly PlayableScenario[], all: readonly RunEntry[], traced: readonly RunEntry[]): MapDetail {
  const [deviceId, sceneId, visibleText] = item.key.split("|");
  const play = views.find((v) => v.deviceId === deviceId) ?? views[0];
  const scene = play.scenes.find((s) => s.id === sceneId)!;
  const visible = visibleText.split(",").filter(Boolean);
  const geo = geometryOf(play, scene);
  const media = new Map(play.media.map((m) => [m.id, m]));
  const active = geo.targets.filter((t) => (t.element === undefined || visible.includes(t.element)) && (t.in === undefined || visible.includes(t.in)));
  const sceneTargets = active.filter((t) => t.in === undefined);
  const visibleScrolling = [...geo.scrolling.values()].filter((s) => visible.includes(s.el.id));

  // Images: the visible elements, a scrolling one at its first position.
  const images: MapImage[] = (scene.elements ?? []).filter((el) => visible.includes(el.id)).flatMap((el) => {
    if (isScrolling(el)) {
      const pano = panoramaOf(el, media);
      const s = geo.scrolling.get(el.id);
      if (!pano || !s) return [];
      return seenTiles(el, pano, s.start).map((t) => ({ file: t.media.file, x: t.x, y: t.y, w: t.w, h: t.h, crop: t.crop }));
    }
    const m = el.media !== undefined ? media.get(el.media) : undefined;
    return m ? [{ file: m.file, x: el.x, y: el.y, w: el.w ?? m.w, h: el.h ?? m.h }] : [];
  });

  const stage = play.stage;
  const clickGrid = new Grid(stage.w, stage.h);
  const moveGrid = new Grid(stage.w, stage.h);
  const clickRuns = new Map<string, Set<number>>();
  let clicksTotal = 0;
  let clicksOnTargets = 0;
  const seriesPoints: Array<{ x: number; y: number; run: number }> = [];
  const moveTimes: number[] = [];
  const targetMoveMs = new Map<string, number>();
  let moveAll = 0;
  let moveRuns = 0;
  const scrollAcc = new Map(visibleScrolling.map((s) => {
    const pano = panoramaOf(s.el, media)!;
    return [s.el.id, { s, pano, clicks: new Grid(pano.w, pano.h), move: new Grid(pano.w, pano.h), total: 0, zoneClicks: new Map<string, number>(), depths: [] as number[], scrolled: 0, runs: 0, via: { wheel: 0, bar: 0, key: 0 } as Record<ScrollVia, number> }];
  }));
  const tracks: Array<MapTrack & { startedAt: string }> = [];
  const inState = item.key.split("|").slice(1).join("|");

  traced.forEach((x, index) => {
    if (x.play.deviceId !== play.deviceId) return;
    const events = x.fact.trace!.events;
    const pos = new Map<string, number>();
    const posOf = (id: string) => pos.get(id) ?? geo.scrolling.get(id)?.start ?? 0;
    const clicks: Array<{ t: number; x: number; y: number }> = [];
    const points: Array<[number, number]> = [];
    const depth = new Map<string, number>();
    const scrolledHere = new Set<string>();
    let moveMs = 0;
    let lastMove: { t: number; target: string | null } | null = null;
    let at: number | null = null;
    for (const e of events) {
      if (e.kind === "scroll" && typeof e.a === "string") {
        pos.set(e.a, Number(e.b) || 0);
        if (`${e.scene}|${e.state}` === inState) scrolledHere.add(e.a);
      }
      if (`${e.scene}|${e.state}` !== inState) {
        lastMove = null;
        continue;
      }
      if (at === null) at = e.t;
      for (const s of visibleScrolling) {
        const seen = posOf(s.el.id) + frameLength(s.el);
        depth.set(s.el.id, Math.max(depth.get(s.el.id) ?? 0, seen));
      }
      if (e.outside) continue;
      const frameOf = () => visibleScrolling.find((s) => toPanorama(s.el, posOf(s.el.id), e.x, e.y) !== null);
      if (e.kind === "click" || e.kind === "contextmenu") {
        clicks.push({ t: e.t, x: e.x, y: e.y });
        const frame = frameOf();
        if (frame) {
          const p = toPanorama(frame.el, posOf(frame.el.id), e.x, e.y)!;
          const acc = scrollAcc.get(frame.el.id)!;
          acc.clicks.add(p.x, p.y);
          acc.total += 1;
          const zone = active.find((t) => t.in === frame.el.id && contains(t.shape, p.x, p.y));
          if (zone) {
            acc.zoneClicks.set(zone.id, (acc.zoneClicks.get(zone.id) ?? 0) + 1);
            clicksOnTargets += 1;
            const set = clickRuns.get(zone.id) ?? new Set<number>();
            set.add(index);
            clickRuns.set(zone.id, set);
            zone.clicks += 1;
          }
        } else {
          clickGrid.add(e.x, e.y);
          const target = sceneTargets.find((t) => contains(t.shape, e.x, e.y));
          if (target) {
            target.clicks += 1;
            clicksOnTargets += 1;
            const set = clickRuns.get(target.id) ?? new Set<number>();
            set.add(index);
            clickRuns.set(target.id, set);
          }
        }
        clicksTotal += 1;
      } else if (e.kind === "move") {
        const frame = frameOf();
        if (frame) {
          const p = toPanorama(frame.el, posOf(frame.el.id), e.x, e.y)!;
          scrollAcc.get(frame.el.id)!.move.add(p.x, p.y);
        } else moveGrid.add(e.x, e.y);
        points.push([e.x, e.y]);
        const target = sceneTargets.find((t) => contains(t.shape, e.x, e.y))?.id ?? null;
        if (lastMove && e.t - lastMove.t <= MOVE_GAP_MS) {
          const dt = e.t - lastMove.t;
          moveMs += dt;
          if (lastMove.target) targetMoveMs.set(lastMove.target, (targetMoveMs.get(lastMove.target) ?? 0) + dt);
        }
        lastMove = { t: e.t, target };
      }
    }
    if (at === null) return;
    for (const s of seriesOf(clicks)) seriesPoints.push({ ...s, run: index });
    if (points.length > 0) {
      moveRuns += 1;
      moveTimes.push(moveMs);
      moveAll += moveMs;
      tracks.push({
        run: x.fact.run ?? x.fact.trace!.run,
        who: x.fact.who ?? "Участник",
        outcome: x.run.outcome,
        outcomeLabel: OUTCOME_LABEL[x.run.outcome],
        leftBy: leftBy(x.run.events, sceneId, at, play, scene),
        at,
        points: thin(points, TRACK_POINTS),
        startedAt: x.fact.trace!.run,
      });
    }
    for (const s of visibleScrolling) {
      const acc = scrollAcc.get(s.el.id)!;
      acc.runs += 1;
      acc.depths.push(Math.min(depth.get(s.el.id) ?? s.start + frameLength(s.el), panoramaLength(acc.pano)));
      if (scrolledHere.has(s.el.id)) acc.scrolled += 1;
      const vias = new Set((x.run.events ?? []).filter((ev): ev is Extract<SimEvent, { type: "scroll" }> => ev.type === "scroll" && ev.element === s.el.id && ev.scene === sceneId).map((ev) => ev.via));
      for (const v of vias) acc.via[v] += 1;
    }
  });

  // Series at one place across runs: grouped by the radius, counted by runs.
  const series: Array<{ x: number; y: number; runs: Set<number> }> = [];
  for (const p of seriesPoints) {
    const near = series.find((s) => Math.hypot(s.x - p.x, s.y - p.y) <= SERIES_RADIUS);
    if (near) near.runs.add(p.run);
    else series.push({ x: p.x, y: p.y, runs: new Set([p.run]) });
  }
  const topMove = [...targetMoveMs.entries()].sort((a, b) => b[1] - a[1])[0];
  const topTarget = topMove ? sceneTargets.find((t) => t.id === topMove[0]) : undefined;

  const protocolRuns = all.filter((x) => x.play.deviceId === play.deviceId && x.run.events !== null && x.run.events.some((e) => "scene" in e && e.scene === sceneId));
  const tracedIn = new Set(traced.filter((x) => x.play.deviceId === play.deviceId).map((x) => x.fact));

  return {
    key: item.key,
    sceneId,
    title: item.title,
    stateLabel: item.stateLabel,
    stage,
    images,
    targets: sceneTargets.map(({ shape: _shape, element: _element, in: _in, ...t }) => ({ ...t, runs: clickRuns.get(t.id)?.size ?? 0 })),
    runs: item.runs,
    clicks: {
      grid: clickGrid.view(),
      total: clicksTotal,
      onTargets: clicksTotal > 0 ? clicksOnTargets / clicksTotal : 0,
      series: series.map((s) => ({ x: s.x, y: s.y, runs: s.runs.size })).sort((a, b) => b.runs - a.runs),
      seriesTotal: seriesPoints.length,
    },
    move: {
      grid: moveGrid.view(),
      runs: moveRuns,
      medianMs: median(moveTimes),
      top: topMove && topTarget && moveAll > 0 ? { title: topTarget.title, kind: topTarget.kind, share: topMove[1] / moveAll } : null,
    },
    input: inputOf(play, scene, protocolRuns, tracedIn),
    nav: navOf(play, scene, sceneTargets, protocolRuns, tracedIn, tracks),
    scroll: [...scrollAcc.values()].map((acc) => {
      const { el } = acc.s;
      const zones = active.filter((t) => t.in === el.id);
      const deepest = Math.max(0, ...acc.depths);
      return {
        id: el.id,
        title: elementTitle(el, media),
        axis: el.scroll,
        frame: { x: el.x, y: el.y, w: el.w, h: el.h },
        tiles: acc.pano.tiles.map((t) => ({ file: t.media.file, offset: t.offset, w: t.media.w, h: t.media.h })),
        w: acc.pano.w,
        h: acc.pano.h,
        start: acc.s.start,
        frameLength: frameLength(el),
        clicks: acc.clicks.view(),
        move: acc.move.view(),
        totalClicks: acc.total,
        targets: zones
          .map((z) => ({ id: z.id, title: z.title, start: el.scroll === "y" ? z.y : z.x, end: el.scroll === "y" ? z.y + z.h : z.x + z.w, clicks: acc.zoneClicks.get(z.id) ?? 0 }))
          .sort((a, b) => b.clicks - a.clicks),
        runs: acc.runs,
        scrolledRuns: acc.scrolled,
        depths: [...acc.depths].sort((a, b) => a - b),
        rowsBelow: zones.filter((z) => (el.scroll === "y" ? z.y : z.x) >= deepest).length,
        via: acc.via,
      };
    }),
  };
}

/** The action a run left the scene by: the last action on its visit from `at`. */
function leftBy(events: readonly SimEvent[] | null, sceneId: string, at: number, play: PlayableScenario, scene: Scene): string | null {
  if (!events) return null;
  let last: string | null = null;
  for (const e of events) {
    if (e.t < at) continue;
    if (e.type === "enter" && e.scene !== sceneId) break;
    if (e.type === "action" && e.scene === sceneId) last = e.id;
  }
  if (last === null) return null;
  const zone = (scene.zones ?? []).find((z) => z.id === last);
  const key = (scene.keys ?? []).find((k) => k.id === last);
  return zone?.title ?? key?.title ?? key?.keys ?? play.menus.flatMap((m) => m.items).find((i) => i.id === last)?.title ?? last;
}

/**
 * A visit of a scene in a protocol: its events `events.slice(i0, i1)`, and its time from the `enter` to the next one —
 * for the trace, whose events of the same millisecond cannot be told apart by index.
 */
interface Visit {
  i0: number;
  i1: number;
  from: number;
  to: number;
}

/** The visits of a scene in a protocol. A protocol starts on the start scene; its first `enter` may be the next one. */
function visitsOf(events: readonly SimEvent[], sceneId: string, start: string): Visit[] {
  const out: Visit[] = [];
  let open: { i0: number; from: number } | null = sceneId === start && events[0]?.type !== "enter" ? { i0: 0, from: 0 } : null;
  events.forEach((e, i) => {
    if (e.type !== "enter") return;
    if (e.scene === sceneId && open === null) open = { i0: i + 1, from: e.t };
    else if (e.scene !== sceneId && open !== null) {
      out.push({ ...open, i1: i, to: e.t });
      open = null;
    }
  });
  if (open !== null) out.push({ ...(open as { i0: number; from: number }), i1: events.length, to: Infinity });
  return out;
}

/** The «Ввод» layer of a scene (П6-21, П6-20): from the protocol of the runs that were on it. */
function inputOf(play: PlayableScenario, scene: Scene, runs: readonly RunEntry[], tracedIn: ReadonlySet<MapFact>): MapDetail["input"] {
  const defs = new Map(play.fields.map((f) => [f.id, f]));
  const fields: InputField[] = (scene.fields ?? [])
    .filter((p) => !p.hidden && p.x !== undefined && p.y !== undefined && p.w !== undefined && p.h !== undefined)
    .map((p) => {
      const def = defs.get(p.field);
      const wrong = new Map<string, number>();
      const via = { typed: 0, pasted: 0, chosen: 0 };
      let entered = 0;
      let wrongRuns = 0;
      for (const x of runs) {
        const events = x.run.events!;
        const ways = new Set<"typed" | "pasted" | "chosen">();
        // The value the run left: the field keeps its value between visits, so a visit without input does not
        // clear an earlier wrong value — only a later input does. One run counts once, in the share and in the value.
        let last: Extract<SimEvent, { type: "value" }> | null = null;
        for (const visit of visitsOf(events, scene.id, play.start)) {
          for (const e of events.slice(visit.i0, visit.i1)) {
            if (e.type !== "value" || e.field !== p.field || e.scene !== scene.id) continue;
            last = e;
            ways.add(def?.kind === "text" ? (e.via === "paste" ? "pasted" : "typed") : "chosen");
          }
        }
        if (last !== null && last.correct === false) {
          wrongRuns += 1;
          const text = valueText(def, last.value);
          wrong.set(text, (wrong.get(text) ?? 0) + 1);
        }
        if (ways.size > 0) entered += 1;
        for (const w of ways) via[w] += 1;
      }
      return {
        id: p.field,
        title: def?.title ?? p.field,
        x: p.x!,
        y: p.y!,
        w: p.w!,
        h: p.h!,
        checked: def?.correct !== undefined,
        runs: runs.length,
        wrongRuns,
        topWrong: [...wrong.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
        via: entered > 0 ? { typed: via.typed / entered, pasted: via.pasted / entered, chosen: via.chosen / entered } : null,
      };
    });
  const consoleTitle = (def: (typeof play.consoles)[number]) => (address: string) => {
    let cmd: ConsoleCommand | undefined;
    const names: string[] = [];
    for (const [i, id] of address.split("/").entries()) {
      cmd = i === 0 ? def.commands?.find((c) => c.id === id) : cmd?.sub?.find((c) => c.id === id);
      if (cmd) names.push(cmd.name);
    }
    return names.join(" ") || address;
  };
  const consoles = (scene.consoles ?? [])
    .filter((c) => !c.hidden)
    .flatMap((c) => {
      const def = play.consoles.find((d) => d.id === c.console);
      if (!def) return [];
      return [consoleView(def, { x: c.x, y: c.y, w: c.w, h: c.h }, scene.id, runs.map((x) => ({ events: x.run.events!, trace: tracedIn.has(x.fact) ? x.fact.trace : null })), consoleTitle(def), play.routes.length > 0)];
    });
  return { fields, consoles };
}

/** «Навигация» of a scene (П6-13). */
function navOf(
  play: PlayableScenario,
  scene: Scene,
  targets: readonly MapTarget[],
  runs: readonly RunEntry[],
  tracedIn: ReadonlySet<MapFact>,
  tracks: Array<MapTrack & { startedAt: string }>,
): NavView {
  const byId = new Map(targets.map((t) => [t.id, t]));
  const defs = new Map(play.fields.map((f) => [f.id, f]));
  const prefilled = (id: string) => {
    if (!id.startsWith("field:")) return false;
    const initial = defs.get(id.slice(6))?.initial;
    return initial !== undefined && initial !== "" && initial !== false;
  };
  const counts = new Map<string, { from: string; to: string; via: NavTransition["via"]; runs: Set<number>; idleRuns: Set<number> }>();
  const firstRanks = new Map<string, number[]>();
  const focusOrder = (scene.focus?.order ?? []).filter((id) => byId.has(id));
  const idleRuns = new Map<string, Set<number>>();
  const bypassRuns = new Map<string, Set<number>>();
  const keyStats = new Map<string, { runs: Set<number>; idle: Set<number>; early: Set<number> }>();
  const bindings = (scene.keys ?? []).map((k) => k.keys);
  const keyboardFields = (scene.fields ?? []).filter((p) => defs.get(p.field)?.kind === "text" && defs.get(p.field)?.correct !== undefined).map((p) => p.field);
  let total = 0;
  let keyboard = 0;
  let traced = 0;

  runs.forEach((x, index) => {
    const events = x.run.events!;
    const trace = tracedIn.has(x.fact) ? x.fact.trace : null;
    if (trace) traced += 1;
    for (const visit of visitsOf(events, scene.id, play.start)) {
      const { from, to } = visit;
      const own = events.slice(visit.i0, visit.i1);
      const steps: Array<{ t: number; target: string; via: NavTransition["via"] | null }> = [];
      for (const e of own) {
        if (!("scene" in e) || e.scene !== scene.id) continue;
        if (e.type === "focus" && e.target && byId.has(e.target)) {
          steps.push({ t: e.t, target: e.target, via: e.key.includes("Tab") ? "tab" : e.key.startsWith("Arrow") || e.key.includes("Arrow") ? "arrows" : "tab" });
        } else if (e.type === "action" && byId.has(`zone:${e.id}`)) {
          steps.push({ t: e.t, target: `zone:${e.id}`, via: e.via === "keyboard" ? null : "pointer" });
        }
      }
      if (trace) {
        let down = -Infinity;
        for (const e of trace.events) {
          if (e.t < from || e.t > to || e.scene !== scene.id) continue;
          if (e.kind === "down") down = e.t;
          if (e.kind === "focus" && typeof e.a === "string" && e.t - down <= POINTER_FOCUS_MS && byId.has(`field:${e.a}`)) steps.push({ t: e.t, target: `field:${e.a}`, via: "pointer" });
          if (e.kind === "keydown" && typeof e.a === "string") {
            const combo = comboOf(e.a, typeof e.b === "string" ? e.b : "", e.c);
            if (combo !== "Enter" && !bindings.includes(combo)) continue;
            const stat = keyStats.get(combo) ?? { runs: new Set<number>(), idle: new Set<number>(), early: new Set<number>() };
            stat.runs.add(index);
            if (combo === "Enter" && !events.some((p) => p.t >= e.t && p.t - e.t <= ENTER_ACTION_MS && (p.type === "action" || p.type === "value" || p.type === "command" || p.type === "focus"))) stat.idle.add(index);
            if (combo !== "Enter") {
              const filled = new Set(events.filter((p) => p.t < e.t && p.type === "value" && p.value !== "").map((p) => (p as { field: string }).field));
              if (keyboardFields.some((f) => !filled.has(f))) stat.early.add(index);
            }
            keyStats.set(combo, stat);
          }
        }
      }
      steps.sort((a, b) => a.t - b.t);
      const seen: string[] = [];
      let current: string | null = null;
      for (const step of steps) {
        if (!seen.includes(step.target)) seen.push(step.target);
        if (step.target === current) continue;
        if (current !== null && step.via !== null) {
          const key = `${current}\u0001${step.target}\u0001${step.via}`;
          const row = counts.get(key) ?? { from: current, to: step.target, via: step.via, runs: new Set<number>(), idleRuns: new Set<number>() };
          row.runs.add(index);
          if (step.via === "tab" && prefilled(step.target)) {
            const field = step.target.slice(6);
            const changed = own.some((e) => e.t >= step.t && e.type === "value" && e.field === field);
            if (!changed) {
              row.idleRuns.add(index);
              const set = idleRuns.get(step.target) ?? new Set<number>();
              set.add(index);
              idleRuns.set(step.target, set);
            }
          }
          counts.set(key, row);
          total += 1;
          if (step.via !== "pointer") keyboard += 1;
        }
        current = step.target;
      }
      seen.forEach((id, rank) => firstRanks.set(id, [...(firstRanks.get(id) ?? []), rank]));
      // Bypassed by the pointer: a field of the focus order never reached while a later one was reached by the pointer.
      for (const [i, id] of focusOrder.entries()) {
        if (seen.includes(id)) continue;
        const later = focusOrder.slice(i + 1);
        if (steps.some((s) => s.via === "pointer" && later.includes(s.target))) {
          const set = bypassRuns.get(id) ?? new Set<number>();
          set.add(index);
          bypassRuns.set(id, set);
        }
      }
    }
  });

  const n = runs.length;
  const centre = (id: string) => {
    const t = byId.get(id)!;
    return { x: t.x + t.w / 2, y: t.y + t.h / 2 };
  };
  const transitions: NavTransition[] = [...counts.values()]
    .map((r) => {
      const a = centre(r.from);
      const b = centre(r.to);
      return { from: r.from, to: r.to, fromTitle: byId.get(r.from)!.title, toTitle: byId.get(r.to)!.title, via: r.via, runs: r.runs.size, x1: a.x, y1: a.y, x2: b.x, y2: b.y, idle: r.idleRuns.size > 0 && r.idleRuns.size >= r.runs.size / 2 };
    })
    .sort((a, b) => b.runs - a.runs);
  const majority = [...firstRanks.entries()]
    .filter(([, ranks]) => n > 0 && ranks.length >= n / 2)
    .sort((a, b) => (median(a[1]) ?? 0) - (median(b[1]) ?? 0))
    .map(([id]) => ({ id, title: byId.get(id)!.title }));
  let mismatch: NavView["order"]["mismatch"] = null;
  for (const id of focusOrder) {
    const idleShare = n > 0 ? (idleRuns.get(id)?.size ?? 0) / n : 0;
    const bypassShare = n > 0 ? (bypassRuns.get(id)?.size ?? 0) / n : 0;
    if (Math.max(idleShare, bypassShare) < MISMATCH_SHARE) continue;
    if (!mismatch || Math.max(idleShare, bypassShare) > Math.max(mismatch.idleShare, mismatch.bypassShare)) mismatch = { title: byId.get(id)!.title, idleShare, bypassShare };
  }
  return {
    runs: n,
    traced,
    transitions,
    total,
    keyboardShare: total > 0 ? keyboard / total : null,
    order: { majority, scenario: focusOrder.map((id) => ({ id, title: byId.get(id)!.title })), mismatch },
    keys: [...keyStats.entries()].map(([keys, s]) => ({ keys, runs: s.runs.size, idleRuns: keys === "Enter" ? s.idle.size : null, earlyRuns: keys === "Enter" ? null : s.early.size })),
    tracks: tracks.sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)).slice(0, TRACKS_MAX).map(({ startedAt: _s, ...t }) => t),
  };
}
