/**
 * @module shared/sim/replay-timeline
 *
 * Step П6 (PLAN_sim_trace_analytics.md, task 6; П6-9, П6-19; analytics-screens.md, cards 2.13 - 2.18): the time axis of
 * a run's replay — the protocol and the full trace on one clock, the marks of the time bar, what the overlay over the
 * scene shows at a moment, and «Пропускать паузы».
 *
 * Both layers count ms from the run's start, so they merge on `t`; at one moment the raw input of the trace goes before
 * the protocol event it led to (a click, then the action it triggered).
 *
 * The time bar marks protocol events: actions and values («действие»), misses, refusals and wrong values («промах или
 * ошибка»), hints («подсказка»); the trace adds the spans away from the tab («ушёл со вкладки») and, for a trace cut by
 * the size limit, the moment pointer movement stopped (`truncatedAt`); the replay view adds the point the run left its
 * route (`shared/sim/analysis.offRoute`). Steps back and forth go from one protocol input to the next.
 *
 * «Пропускать паузы»: a stretch longer than {@link PAUSE_MS} without any event of either layer is shown as
 * {@link PAUSE_SHOWN_MS}. The mapping between the run's time and the time shown is monotonic both ways.
 *
 * The overlay at a moment (trace only): the pointer where the last pointer event put it — none before the first one,
 * past `truncatedAt` (movement was not written) and while away from the tab; the trail of the last
 * {@link TRAIL_MS} on the current scene; the clicks of the last {@link CLICK_MS}; the keys held — a key pressed and not
 * yet released, or pressed within {@link KEYS_MS}, with its modifiers.
 *
 * Pure and framework-free.
 */
import type { SimEvent } from "./contract";
import { TRACE_MOD } from "./trace-codec";
import type { ReadTrace, TraceReadEvent } from "./trace-read";

/** A stretch without events longer than this is a pause. */
export const PAUSE_MS = 3000;
/** A pause is shown this long with «Пропускать паузы». */
export const PAUSE_SHOWN_MS = 1000;
/** The pointer trail: this long behind the moment. */
export const TRAIL_MS = 2000;
/** A click stays on the scene this long. */
export const CLICK_MS = 700;
/** A key stays in the strip this long after it was pressed. */
export const KEYS_MS = 1000;

/** A mark of the time bar. */
export interface TimelineMark {
  t: number;
  kind: "act" | "miss" | "hint" | "away" | "off";
  /** The protocol event of the mark. */
  index?: number;
}

/** An event of either layer, merged on the run's clock. */
export interface MergedEvent {
  t: number;
  layer: "trace" | "protocol";
  /** Index in its own layer. */
  index: number;
}

/** The time axis of one run's replay. */
export interface Timeline {
  /** Length of the run, ms. */
  durationMs: number;
  marks: TimelineMark[];
  /** Spans away from the tab. */
  away: Array<{ from: number; to: number }>;
  /** Pointer movement stopped here (the size limit); `null` — written to the end. */
  cutAt: number | null;
  /** The times of protocol inputs: the steps back and forth. */
  steps: number[];
  /** Pauses longer than {@link PAUSE_MS}: from the event before to the event after. */
  pauses: Array<{ from: number; to: number }>;
}

/** Protocol events that are inputs of the participant (what a step goes to). */
const INPUTS: ReadonlySet<SimEvent["type"]> = new Set([
  "action", "blocked", "miss", "value", "focus", "menu", "hintclose", "command", "answer", "consolekey", "scroll", "declare", "exit", "timeout",
]);

/**
 * Both layers on one clock: by time, the trace first at one moment.
 *
 * @param events The protocol.
 * @param trace The trace; `null` — the protocol alone.
 */
export function mergeLayers(events: readonly SimEvent[], trace: ReadTrace | null): MergedEvent[] {
  const out: MergedEvent[] = [
    ...(trace?.events ?? []).map((e, index) => ({ t: e.t, layer: "trace" as const, index })),
    ...events.map((e, index) => ({ t: e.t, layer: "protocol" as const, index })),
  ];
  return out.sort((a, b) => a.t - b.t || (a.layer === b.layer ? a.index - b.index : a.layer === "trace" ? -1 : 1));
}

/** The mark kind of a protocol event; `null` — not marked. */
function markOf(e: SimEvent): TimelineMark["kind"] | null {
  switch (e.type) {
    case "action":
      return e.role === "trap" || e.step === "foul" ? "miss" : "act";
    case "command":
      return e.error !== undefined ? "miss" : "act";
    case "value":
      return e.correct === false ? "miss" : "act";
    case "miss":
    case "blocked":
      return "miss";
    case "hint":
      return "hint";
    default:
      return null;
  }
}

/**
 * The time axis of a run.
 *
 * @param events The protocol.
 * @param trace The trace; `null` — a replay by the protocol.
 * @param durationMs The length of the run.
 * @param off Where the run left its route; `null` or absent — it did not.
 */
export function buildTimeline(events: readonly SimEvent[], trace: ReadTrace | null, durationMs: number, off?: { t: number; index: number } | null): Timeline {
  const end = Math.max(durationMs, trace?.end ?? 0, events.length ? events[events.length - 1].t : 0);
  const marks: TimelineMark[] = [];
  events.forEach((e, index) => {
    const kind = markOf(e);
    if (kind) marks.push({ t: e.t, kind, index });
  });
  const away: Timeline["away"] = [];
  let since: number | null = null;
  for (const e of trace?.events ?? []) {
    if (e.kind === "hidden" && since === null) since = e.t;
    if (e.kind === "visible" && since !== null) {
      away.push({ from: since, to: e.t });
      since = null;
    }
  }
  if (since !== null) away.push({ from: since, to: end });
  for (const a of away) marks.push({ t: a.from, kind: "away" });
  if (off) marks.push({ t: off.t, kind: "off", index: off.index });
  marks.sort((a, b) => a.t - b.t);

  const times = [0, ...mergeLayers(events, trace).map((m) => m.t), end];
  const pauses: Timeline["pauses"] = [];
  for (let i = 1; i < times.length; i += 1) {
    if (times[i] - times[i - 1] > PAUSE_MS) pauses.push({ from: times[i - 1], to: times[i] });
  }
  return {
    durationMs: end,
    marks,
    away,
    cutAt: trace?.truncatedAt ?? null,
    steps: [...new Set(events.filter((e) => INPUTS.has(e.type)).map((e) => e.t))].sort((a, b) => a - b),
    pauses,
  };
}

/** The time shown for a moment of the run. */
export interface PauseSkip {
  /** Length shown. */
  shownMs: number;
  toShown(t: number): number;
  toReal(shown: number): number;
}

/**
 * «Пропускать паузы»: the run's time and the time shown. Without skipping both are the same.
 *
 * @param timeline The time axis.
 * @param skip Skip the pauses.
 */
export function pauseSkip(timeline: Timeline, skip: boolean): PauseSkip {
  // Knots of a piecewise linear map: a pause runs from its start to its end in PAUSE_SHOWN_MS.
  const knots: Array<[number, number]> = [[0, 0]];
  let shift = 0;
  for (const p of skip ? timeline.pauses : []) {
    knots.push([p.from, p.from - shift]);
    shift += p.to - p.from - PAUSE_SHOWN_MS;
    knots.push([p.to, p.to - shift]);
  }
  knots.push([timeline.durationMs, timeline.durationMs - shift]);
  const along = (value: number, from: 0 | 1): number => {
    const to = from === 0 ? 1 : 0;
    if (value <= 0) return 0;
    for (let i = 1; i < knots.length; i += 1) {
      const [a, b] = [knots[i - 1], knots[i]];
      if (value <= b[from]) return b[from] === a[from] ? a[to] : a[to] + ((value - a[from]) / (b[from] - a[from])) * (b[to] - a[to]);
    }
    const last = knots[knots.length - 1];
    return last[to] + (value - last[from]);
  };
  return { shownMs: timeline.durationMs - shift, toShown: (t) => along(t, 0), toReal: (s) => along(s, 1) };
}

/**
 * The next protocol input after a moment; `null` — none.
 *
 * @param timeline The time axis.
 * @param t The moment.
 */
export function nextStep(timeline: Timeline, t: number): number | null {
  return timeline.steps.find((s) => s > t) ?? null;
}

/**
 * The protocol input before a moment; `null` — none.
 *
 * @param timeline The time axis.
 * @param t The moment.
 */
export function prevStep(timeline: Timeline, t: number): number | null {
  const before = timeline.steps.filter((s) => s < t);
  return before.length ? before[before.length - 1] : null;
}

/**
 * The protocol event current at a moment: the last one at or before it; `-1` — none yet.
 *
 * @param events The protocol.
 * @param t The moment.
 */
export function rowAt(events: readonly SimEvent[], t: number): number {
  let at = -1;
  for (let i = 0; i < events.length && events[i].t <= t; i += 1) at = i;
  return at;
}

/** What the overlay over the scene shows at a moment. */
export interface OverlayAt {
  /** The pointer; `null` — not known now. */
  pointer: { x: number; y: number; down: boolean } | null;
  /** The trail on the current scene, oldest first. */
  trail: Array<{ x: number; y: number }>;
  /** Clicks still shown; `age` — 0 just now, 1 about to go. */
  clicks: Array<{ x: number; y: number; age: number }>;
  /** Keys held, with modifiers first: «Ctrl», «V». */
  keys: string[];
  /** Away from the tab now. */
  away: boolean;
}

const POINTER: ReadonlySet<string> = new Set(["move", "down", "up", "click", "dblclick", "contextmenu", "wheel"]);
const CLICKS: ReadonlySet<string> = new Set(["click", "dblclick", "contextmenu"]);

/** A key as the strip names it. */
function keyLabel(e: TraceReadEvent): string {
  const key = typeof e.b === "string" ? e.b : "";
  const code = typeof e.a === "string" ? e.a : "";
  if (key.length === 1) return key.toUpperCase();
  if (key === " ") return "Space";
  return key || code;
}

/** Modifiers of a key event, in the usual order. */
function modsOf(e: TraceReadEvent): string[] {
  const c = typeof e.c === "number" ? e.c : 0;
  return [
    ...(c & TRACE_MOD.ctrl ? ["Ctrl"] : []),
    ...(c & TRACE_MOD.alt ? ["Alt"] : []),
    ...(c & TRACE_MOD.shift ? ["Shift"] : []),
    ...(c & TRACE_MOD.meta ? ["Meta"] : []),
  ];
}

const MODIFIER_KEYS: ReadonlySet<string> = new Set(["Control", "Shift", "Alt", "Meta"]);

/**
 * The overlay at a moment.
 *
 * @param trace The trace.
 * @param t The moment.
 */
export function overlayAt(trace: ReadTrace, t: number): OverlayAt {
  let pointer: OverlayAt["pointer"] = null;
  let scene: string | null = null;
  let away = false;
  let lastKey: { at: number; labels: string[]; held: boolean } | null = null;
  const clicks: OverlayAt["clicks"] = [];
  const cut = trace.truncatedAt;
  for (const e of trace.events) {
    if (e.t > t) break;
    if (e.kind === "hidden") away = true;
    if (e.kind === "visible") away = false;
    if (e.scene !== scene) scene = e.scene;
    if (POINTER.has(e.kind) && !e.outside && typeof e.x === "number" && typeof e.y === "number") {
      const held: boolean = (pointer as OverlayAt["pointer"])?.down ?? false;
      pointer = { x: e.x, y: e.y, down: e.kind === "down" ? true : e.kind === "up" ? false : held };
      if (CLICKS.has(e.kind) && t - e.t <= CLICK_MS) clicks.push({ x: e.x, y: e.y, age: (t - e.t) / CLICK_MS });
    }
    if (e.kind === "keydown") {
      const key = typeof e.b === "string" ? e.b : "";
      const labels = MODIFIER_KEYS.has(key) ? modsOf(e) : [...modsOf(e), keyLabel(e)];
      lastKey = { at: e.t, labels, held: true };
    }
    if (e.kind === "keyup" && lastKey) lastKey = { ...lastKey, held: false };
  }
  const trail: OverlayAt["trail"] = [];
  if (pointer) {
    for (const e of trace.events) {
      if (e.t > t) break;
      if (e.t < t - TRAIL_MS || e.scene !== scene || !POINTER.has(e.kind) || e.outside) continue;
      if (typeof e.x === "number" && typeof e.y === "number") trail.push({ x: e.x, y: e.y });
    }
  }
  const movementKnown = cut === null || t <= cut;
  return {
    pointer: movementKnown && !away ? pointer : null,
    trail: movementKnown && !away ? trail : [],
    clicks,
    keys: lastKey && (lastKey.held || t - lastKey.at <= KEYS_MS) ? lastKey.labels : [],
    away,
  };
}
