/**
 * @module features/sim-editor/recording/visits
 * @description The order of the pass in a recording: visits of frames, pauses and parts, plan of the recording import,
 * stage И1, task Р4. Pure: works on the checked description (`./schema`) and knows nothing of images.
 *
 * - **Visits** (decision 4, card 19.31). The recorder saves an image once: a screen the participant returns to is not a
 *   new frame, the events after the return point at the saved one (`events[].frame`). So the pass is rebuilt from a
 *   timeline of frames (at `frames[].t`) and events (at `events[].t`): a new frame opens its first visit, an event that
 *   points at another frame than the current one opens a return to it. A return after which nothing happened (the last
 *   screen of the recording) leaves no trace and gives no visit. Every event belongs to the visit current at its time;
 *   an event without a frame (outside the target, a pause, a change of target) too.
 * - **How a visit came** (decision 18, cards 19.36 and 19.37). By an action — the last click, key, text series or wheel
 *   of the previous visit made after the last «Продолжить»; across a pause of the recording when the pause fell in the
 *   previous visit after its last action; by itself otherwise, with the time between the visits as the delay. The rule
 *   needs `click` and `key` in `signals`: without them a missing event means nothing, and the cause is unknown.
 * - **Pauses** (card 19.37): a row for each pause between the first and the last visit; a pause before the first frame
 *   or after which no visit starts gives none.
 * - **Parts** (decision 6, card 19.46): a run of visits whose frames have one size, within 2 % per side of the size the
 *   part began with. A change of target to a window of the same size is a report line, not a part.
 *
 * Grouping frames into scenes, roles and actions are tasks Р5–Р7: here a visit is a visit of a FRAME.
 */
import type { RecEvent, Recording } from "./schema";

/** The share by which a side may differ and still be the same part (card 19.46, the owner 2026-12-25). */
export const PART_TOLERANCE = 0.02;

/** The shortest delay of a transition across a pause (decision 18). */
export const MIN_PAUSE_DELAY_MS = 1000;

/** Event kinds made by the participant: they lead from one screen to the next. */
const ACTIONS: ReadonlySet<RecEvent["type"]> = new Set(["click", "key", "text", "wheel"]);

/** How a visit came about. */
export type VisitCause =
  /** The first visit of the recording. */
  | { kind: "start" }
  /** An action of the previous visit; `event` is its index in `events`. */
  | { kind: "action"; event: number }
  /** The screen changed by itself, `delayMs` after the previous visit began. */
  | { kind: "time"; delayMs: number }
  /**
   * The screen changed across a pause: `delayMs` is how long the screen stood before the pause, not less than
   * {@link MIN_PAUSE_DELAY_MS}; `pause` is the index in {@link Passage.pauses}.
   */
  | { kind: "pause"; delayMs: number; pause: number }
  /** No action before it, and the recording does not record both clicks and keys. */
  | { kind: "unknown" };

/** One visit of a frame. */
export interface Visit {
  /** Its place in the pass, from 0. */
  index: number;
  /** The id of the frame on the screen. */
  frame: number;
  /** When it began: the time of the frame for a first visit, of its first event for a return. */
  t: number;
  /** True for the first visit of the frame, false for a return. */
  first: boolean;
  /** The indices in `events` of the events made during it, in the order of time. */
  events: number[];
  /** How it came. */
  cause: VisitCause;
  /** The index of its part in {@link Passage.parts}. */
  part: number;
}

/** A pause of the recording that gets a row in the list (card 19.37). */
export interface PauseRow {
  /** When it began. */
  t: number;
  /** When it ended, or null when the recording was stopped on pause. */
  end: number | null;
  /** The index of the visit current when it began. */
  afterVisit: number;
}

/** A run of visits with frames of one size (card 19.46). */
export interface Part {
  /** Its place, from 0. */
  index: number;
  /** The size of its first frame. */
  size: { w: number; h: number };
  /** The index of its first visit. */
  firstVisit: number;
  /** The index of its last visit. */
  lastVisit: number;
  /** Whether a change of target lies between it and the previous part. */
  target: boolean;
}

/** Facts for the report of the import. */
export type PassageNote =
  /** The target changed to a window of the same size: «Цель сменилась в 1:05» (card 19.36). */
  | { kind: "target-same-size"; t: number }
  /** An event points at a frame the description does not have; it went to the visit current at its time. */
  | { kind: "unknown-frame"; event: number; frame: number };

/** The pass rebuilt from a recording. */
export interface Passage {
  visits: Visit[];
  pauses: PauseRow[];
  parts: Part[];
  notes: PassageNote[];
  /** Whether a screen change without an action means the system changed it (decision 18). */
  timeRule: boolean;
}

/** One point of the timeline. */
type Point = { t: number; frame: number; event: number | null };

/**
 * Rebuild the pass of a recording.
 *
 * @param rec - The checked description.
 * @returns Visits, pauses, parts and report facts.
 */
export function passageOf(rec: Recording): Passage {
  const known = new Map(rec.frames.map((f) => [f.id, f]));
  const notes: PassageNote[] = [];
  const timeRule = rec.capture.mode === "full" && rec.signals.includes("click") && rec.signals.includes("key");

  // The timeline: frames at their time, events at theirs; at one moment the frame goes first, because an event names
  // the frame that was on the screen before it. The sort is stable, so the file order settles the rest.
  const points: (Point & { order: number })[] = [
    ...rec.frames.map((f, i) => ({ t: f.t, frame: f.id, event: null, order: i })),
    ...rec.events.map((e, i) => ({
      t: e.t,
      frame: "frame" in e && typeof e.frame === "number" ? e.frame : 0,
      event: i,
      order: rec.frames.length + i,
    })),
  ].sort((a, b) => a.t - b.t || a.order - b.order);

  const visits: Visit[] = [];
  // Events met before the first frame wait for the first visit.
  const pending: number[] = [];
  const seen = new Set<number>();
  const open = (frame: number, t: number): Visit => {
    const first = !seen.has(frame);
    const v: Visit = { index: visits.length, frame, t, first, events: [], cause: { kind: "start" }, part: 0 };
    seen.add(frame);
    visits.push(v);
    return v;
  };

  for (const p of points) {
    const current = visits[visits.length - 1];
    if (p.event === null) {
      // An event that named the frame before the frame's own time has already opened its visit.
      if (!seen.has(p.frame)) open(p.frame, p.t);
      continue;
    }
    let frame = p.frame;
    if (frame && !known.has(frame)) {
      notes.push({ kind: "unknown-frame", event: p.event, frame });
      frame = 0;
    }
    const target = frame && (!current || current.frame !== frame) ? open(frame, p.t) : current;
    // An event before the first frame belongs to the first visit.
    (target ? target.events : pending).push(p.event);
  }
  if (visits.length) visits[0].events.unshift(...pending);

  const pauses = pausesOf(rec, visits);
  visits.forEach((v, i) => {
    if (i > 0) v.cause = causeOf(rec, visits[i - 1], v, pauses, timeRule);
  });
  const parts = partsOf(rec, visits, known, notes);
  return { visits, pauses, parts, notes, timeRule };
}

/**
 * The pauses that get a row: from `pause` to the next `resume`, between the first and the last visit.
 *
 * @param rec - The description.
 * @param visits - The visits, in order.
 * @returns The rows, in order of time.
 */
function pausesOf(rec: Recording, visits: Visit[]): PauseRow[] {
  const out: PauseRow[] = [];
  if (!visits.length) return out;
  const events = rec.events.map((e, i) => ({ e, i })).sort((a, b) => a.e.t - b.e.t || a.i - b.i);
  let start: number | null = null;
  const close = (end: number | null) => {
    if (start === null) return;
    const t = start;
    start = null;
    if (t < visits[0].t || !visits.some((v) => v.t > t)) return;
    let after = 0;
    for (const v of visits) if (v.t <= t) after = v.index;
    out.push({ t, end, afterVisit: after });
  };
  for (const { e } of events) {
    if (e.type === "pause" && start === null) start = e.t;
    else if (e.type === "resume") close(e.t);
  }
  close(null);
  return out;
}

/**
 * How a visit came, from the events of the visit before it.
 *
 * @param rec - The description.
 * @param prev - The previous visit.
 * @param v - The visit.
 * @param pauses - The pause rows.
 * @param timeRule - Whether a change without an action means the system made it.
 * @returns The cause.
 */
function causeOf(rec: Recording, prev: Visit, v: Visit, pauses: PauseRow[], timeRule: boolean): VisitCause {
  // A pause that began in the previous visit, and the time the recording was last resumed.
  let pause = -1;
  pauses.forEach((p, i) => {
    if (p.afterVisit === prev.index && p.t < v.t) pause = i;
  });
  const resumed = pause >= 0 ? (pauses[pause].end ?? Infinity) : -Infinity;
  for (let k = prev.events.length - 1; k >= 0; k--) {
    const i = prev.events[k];
    const e = rec.events[i];
    if (ACTIONS.has(e.type) && e.t >= resumed) return { kind: "action", event: i };
  }
  if (!timeRule) return { kind: "unknown" };
  if (pause >= 0) {
    return { kind: "pause", delayMs: Math.max(MIN_PAUSE_DELAY_MS, pauses[pause].t - prev.t), pause };
  }
  return { kind: "time", delayMs: Math.max(0, v.t - prev.t) };
}

/**
 * Split the visits into parts by the size of their frames.
 *
 * @param rec - The description.
 * @param visits - The visits; their `part` is set here.
 * @param known - The frames by id.
 * @param notes - Report facts; a change of target that keeps the size is added.
 * @returns The parts.
 */
function partsOf(
  rec: Recording,
  visits: Visit[],
  known: Map<number, Recording["frames"][number]>,
  notes: PassageNote[],
): Part[] {
  const parts: Part[] = [];
  const targets = rec.events.filter((e) => e.type === "target").map((e) => e.t);
  for (const v of visits) {
    const size = known.get(v.frame)!.size;
    const last = parts[parts.length - 1];
    if (last && sameSize(last.size, size)) {
      last.lastVisit = v.index;
    } else {
      const from = last ? visits[v.index - 1].t : -Infinity;
      parts.push({
        index: parts.length,
        size,
        firstVisit: v.index,
        lastVisit: v.index,
        target: last !== undefined && targets.some((t) => t >= from && t <= v.t),
      });
    }
    v.part = parts.length - 1;
  }
  // A change of target followed by a visit of the same part kept the size.
  for (const t of targets) {
    const next = visits.find((v) => v.t >= t);
    const before = next && next.index > 0 ? visits[next.index - 1] : undefined;
    if (next && before && before.t <= t && before.part === next.part) notes.push({ kind: "target-same-size", t });
  }
  return parts;
}

/**
 * Whether two frame sizes are one part: each side within {@link PART_TOLERANCE} of the part's size.
 *
 * @param part - The size the part began with.
 * @param size - The size of a frame.
 * @returns True when the frame belongs to the part.
 */
export function sameSize(part: { w: number; h: number }, size: { w: number; h: number }): boolean {
  return Math.abs(size.w - part.w) < part.w * PART_TOLERANCE && Math.abs(size.h - part.h) < part.h * PART_TOLERANCE;
}

/**
 * The visits of one frame, in the order of the pass: the «Посещения» of a row (decision 4, card 19.31).
 *
 * @param passage - The pass.
 * @param frame - The id of the frame.
 * @returns Its visits.
 */
export function visitsOfFrame(passage: Passage, frame: number): Visit[] {
  return passage.visits.filter((v) => v.frame === frame);
}
