/**
 * @module shared/sim/trace-read
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 1): reading the full trace of one scenario run back as one
 * stream of events. The trace is stored chunk by chunk (`shared/sim/trace-codec`), each chunk decodes on its own, and
 * chunks may be missing — lost on the way, refused by the server, unreadable. Reading:
 *
 *   - orders the chunks by `seq` and drops repeats and chunks of another run or another format version;
 *   - marks a missing chunk as a gap with the time span it hides, instead of pretending the stream is whole;
 *   - gives every event its scene and state from the nearest preceding `state` event. A chunk does not repeat the
 *     state at its start, so after a gap the scene is unknown (`null`) until the next `state` event: the missing
 *     chunk may have changed it;
 *   - says where pointer movement stopped when the run hit its size limit (`truncated`).
 *
 * The module is pure and host-free: the server reads stored chunks with it, the editor's «Тестовый прогон» and the
 * debug player read the chunks they kept in memory (П6-10).
 */
import { TRACE_FORMAT_VERSION, decodeTraceChunk, type DecodedTraceEvent, type TraceChunk, type TraceHead } from "./trace-codec";

/** An event of a read trace: a decoded event with the scene and state it happened in. */
export interface TraceReadEvent extends DecodedTraceEvent {
  /** Scene id from the nearest preceding `state` event; `null` before the first one or after a gap. */
  scene: string | null;
  /** State key of that scene (visible elements, sorted, comma-joined); `null` as `scene`. */
  state: string | null;
}

/** Missing chunks between two present ones (or before the first present one). */
export interface TraceGap {
  /** First and last missing `seq`, inclusive. */
  seqFrom: number;
  seqTo: number;
  /** Time of the last event before the gap, ms since the run started; `null` when the gap opens the trace. */
  from: number | null;
  /** Time of the first event after the gap; `null` when nothing readable follows. */
  to: number | null;
}

/** One run's trace, read. */
export interface ReadTrace {
  /** `SimResult.startedAt` of the run. */
  run: string;
  /** The header; `null` when chunk 0 is missing. */
  head: TraceHead | null;
  /** All events in time order. */
  events: TraceReadEvent[];
  /** Missing chunks; a tail lost after the last present chunk is not a gap — {@link ReadTrace.final} tells it. */
  gaps: TraceGap[];
  /** The final chunk is present: the trace reaches the end of the run. */
  final: boolean;
  /** The final chunk is present and no chunk is missing. */
  complete: boolean;
  /** Pointer movement was dropped by the run's size limit. */
  truncated: boolean;
  /** When movement stopped: the last movement before the limit, ms since the run started; `null` if not truncated. */
  truncatedAt: number | null;
  /** Time of the last event, ms since the run started; 0 for an empty trace. */
  end: number;
}

const isIntArray = (v: unknown, length: number): v is number[] =>
  Array.isArray(v) && v.length === length && v.every((n) => typeof n === "number" && Number.isInteger(n));

/**
 * Is a value a chunk this module can read: the known format version, the columns of one length, integers only?
 * A stored body is checked with it before reading, so a damaged chunk becomes a gap rather than an error.
 *
 * @param value A parsed chunk body.
 * @returns `true` for a readable chunk.
 */
export function isTraceChunk(value: unknown): value is TraceChunk {
  if (!value || typeof value !== "object") return false;
  const c = value as Record<string, unknown>;
  if (c.v !== TRACE_FORMAT_VERSION || typeof c.run !== "string") return false;
  if (typeof c.seq !== "number" || !Number.isInteger(c.seq) || c.seq < 0) return false;
  if (typeof c.t0 !== "number" || typeof c.x0 !== "number" || typeof c.y0 !== "number") return false;
  if (!Array.isArray(c.s) || !c.s.every((s) => typeof s === "string")) return false;
  if (!Array.isArray(c.k)) return false;
  const length = c.k.length;
  return (["dt", "k", "x", "y", "a", "b", "c", "f"] as const).every((col) => isIntArray(c[col], length));
}

/**
 * Read one run's chunks as one stream of events.
 *
 * @param run `SimResult.startedAt` of the run: chunks of another run are dropped.
 * @param chunks The chunks found, in any order; repeats are dropped (the first one stays).
 * @returns The read trace.
 */
export function readTrace(run: string, chunks: readonly TraceChunk[]): ReadTrace {
  const bySeq = new Map<number, TraceChunk>();
  for (const c of chunks) {
    if (c.run !== run || !isTraceChunk(c) || bySeq.has(c.seq)) continue;
    bySeq.set(c.seq, c);
  }
  const ordered = [...bySeq.values()].sort((p, q) => p.seq - q.seq);

  const events: TraceReadEvent[] = [];
  const gaps: TraceGap[] = [];
  let scene: string | null = null;
  let state: string | null = null;
  let expected = 0;
  let truncatedAt: number | null = null;
  let lastMove: number | null = null;
  let final = false;
  // Gaps still waiting for the first event after them (an empty chunk may follow a gap).
  let open: TraceGap[] = [];

  for (const chunk of ordered) {
    if (chunk.seq > expected) {
      const gap: TraceGap = { seqFrom: expected, seqTo: chunk.seq - 1, from: events.length ? events[events.length - 1].t : null, to: null };
      gaps.push(gap);
      open.push(gap);
      // The missing chunk may have changed the scene: unknown until the next `state` event.
      scene = null;
      state = null;
    }
    expected = chunk.seq + 1;
    for (const e of decodeTraceChunk(chunk)) {
      if (open.length) {
        for (const gap of open) gap.to = e.t;
        open = [];
      }
      if (e.kind === "state") {
        scene = typeof e.a === "string" ? e.a : null;
        state = scene === null ? null : typeof e.b === "string" ? e.b : "";
      }
      if (e.kind === "move") lastMove = e.t;
      events.push({ ...e, scene, state });
    }
    // Movement stops inside the first chunk that carries the flag: after its last movement, or at its start.
    if (chunk.truncated === true && truncatedAt === null) truncatedAt = lastMove ?? chunk.t0;
    if (chunk.final) {
      // The final chunk closes the run: nothing after it belongs to the run.
      final = true;
      break;
    }
  }

  // The header rides in chunk 0 only.
  const head = bySeq.get(0)?.head ?? null;
  return {
    run,
    head,
    events,
    gaps,
    final,
    complete: final && gaps.length === 0,
    truncated: truncatedAt !== null,
    truncatedAt,
    end: events.length ? events[events.length - 1].t : 0,
  };
}
