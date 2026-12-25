/**
 * @module shared/sim/trace-codec
 * @description The format of the full trace of a scenario run (steps П2 and П5, v2-design.md, 3.2–3.3;
 * PLAN_sim_trace.md, П2-3 and П2-4). The trace is the raw input of the participant — pointer, keyboard,
 * focus and window, the player's panel — written beside the protocol and never used for grading.
 *
 * A run's trace travels in chunks. A chunk is one JSON object of parallel integer columns: `dt` — time since
 * the previous event of the chunk (the first event's time is `t0`, ms since the run started), `k` — the kind of
 * the event ({@link TRACE_KIND}), `x` / `y` — the pointer position as a difference from the previous pointer
 * event of the chunk (the first one from `x0` / `y0`), `a`, `b`, `c` — parameters of the kind, `f` — flags
 * ({@link TRACE_FLAG}). Strings (keys, field ids, values, state keys) go into the chunk's own dictionary `s`,
 * the columns hold their indexes. Every chunk decodes on its own; the header `head` rides only in chunk 0.
 *
 * A chunk is sent gzip-compressed through the browser's `CompressionStream` (no dependency), base64 in a JSON
 * body; without `CompressionStream` the same JSON goes uncompressed (`enc: "json"`).
 */

/** Version of the chunk format. */
export const TRACE_FORMAT_VERSION = 1;

/** The limit of a run's trace before compression (v2-design.md, 3.3): above it pointer movement stops. */
export const TRACE_RUN_LIMIT_BYTES = 2 * 1024 * 1024;

/** A chunk goes out early when its JSON would grow past this (PLAN_sim_trace.md, П2-6). */
export const TRACE_CHUNK_LIMIT_BYTES = 256 * 1024;

/** Kinds of trace events (the column `k`). Codes 40–49 are reserved for touch (step 9). */
export const TRACE_KIND = {
  /** Pointer moved; `x`, `y`. Not written past the run limit. */
  move: 1,
  /** Button pressed; `x`, `y`, `a` — the button (0 left, 1 middle, 2 right). */
  down: 2,
  /** Button released; as `down`. */
  up: 3,
  click: 4,
  dblclick: 5,
  contextmenu: 6,
  /** Wheel; `x`, `y`, `a` — vertical pixels, `b` — horizontal pixels. */
  wheel: 7,
  /** A scrolling element scrolled; `a` — the element id (string), `b` — its position in scene px. */
  scroll: 8,
  /** Key pressed; `a` — physical key (`code`, string), `b` — character (`key`, string), `c` — modifiers. */
  keydown: 9,
  /** Key released; as `keydown`. */
  keyup: 10,
  /** The value of a field after a change; `a` — field id, `b` — value (strings). */
  value: 11,
  /** Paste into a field; `a` — field id or `-1` (not in a field). */
  paste: 12,
  copy: 13,
  cut: 14,
  /** IME composition started; `a` — field id. */
  compositionstart: 15,
  /** IME composition ended; `a` — field id, `b` — the composed text. */
  compositionend: 16,
  /** A field took focus; `a` — field id. */
  focus: 17,
  /** A field lost focus; `a` — field id. */
  blur: 18,
  /** The tab went hidden. */
  hidden: 19,
  /** The tab came back. */
  visible: 20,
  /** Full screen left. */
  fullscreenExit: 21,
  /** Full screen entered. */
  fullscreenEnter: 22,
  /** Window size or scene scale changed; `a` — window width, `b` — height (CSS px), `c` — scale × 1000. */
  resize: 23,
  /** The scene or its state changed; `a` — scene id, `b` — state key (visible elements, sorted, comma-joined). */
  state: 24,
  /** A player panel action; `a` — its name ({@link TracePanelAction}). */
  panel: 25,
  /** The run ended; `a` — the outcome. */
  end: 26,
} as const;

/** A trace event kind name. */
export type TraceKindName = keyof typeof TRACE_KIND;

/** Flags of an event (the column `f`). */
export const TRACE_FLAG = {
  /** A pointer event outside the scene (for example on the panel): `x`, `y` are window CSS px, not scene px. */
  outside: 1,
} as const;

/** Modifier bits of a key event (the column `c` of `keydown` / `keyup`). */
export const TRACE_MOD = { shift: 1, ctrl: 2, alt: 4, meta: 8 } as const;

/** Player panel actions (v2-design.md, 3.2, «Панель плеера»). */
export type TracePanelAction = "exit-open" | "exit-stay" | "exit-leave" | "hint-shown" | "hint-closed" | "declare";

/** Kinds that carry a pointer position in `x` / `y`. */
const POINTER_KINDS: ReadonlySet<number> = new Set([
  TRACE_KIND.move, TRACE_KIND.down, TRACE_KIND.up, TRACE_KIND.click, TRACE_KIND.dblclick, TRACE_KIND.contextmenu, TRACE_KIND.wheel,
]);

/** Kinds whose `a` is a string index. */
const STRING_A: ReadonlySet<number> = new Set([
  TRACE_KIND.scroll, TRACE_KIND.keydown, TRACE_KIND.keyup, TRACE_KIND.value, TRACE_KIND.paste, TRACE_KIND.copy, TRACE_KIND.cut,
  TRACE_KIND.compositionstart, TRACE_KIND.compositionend, TRACE_KIND.focus, TRACE_KIND.blur, TRACE_KIND.state, TRACE_KIND.panel,
  TRACE_KIND.end,
]);

/** Kinds whose `b` is a string index. */
const STRING_B: ReadonlySet<number> = new Set([
  TRACE_KIND.keydown, TRACE_KIND.keyup, TRACE_KIND.value, TRACE_KIND.compositionend, TRACE_KIND.state,
]);

/** The header of a run's trace (v2-design.md, 3.2, «Шапка»); in chunk 0 only. */
export interface TraceHead {
  /** `SimResult.startedAt` of the run — the key the trace is found by. */
  startedAt: string;
  /** Device id played (`variants[].id`) and its type. */
  device: string;
  deviceType: string;
  /** The scene size in scene px. */
  stage: { w: number; h: number };
  /** Screen and window size, CSS px. */
  screen: { w: number; h: number };
  window: { w: number; h: number };
  dpr: number;
  pointer: "fine" | "coarse" | "none";
  hover: boolean;
  language: string;
  /** The host showed the rules window before the run. */
  rules: boolean;
}

/** One event as the recorder hands it to the codec; absent fields are 0 / no string. */
export interface TraceEvent {
  /** Ms since the run started. */
  t: number;
  kind: TraceKindName;
  x?: number;
  y?: number;
  /** A number, or a string for the kinds that take one. */
  a?: number | string;
  b?: number | string;
  c?: number;
  outside?: boolean;
}

/** A chunk as JSON (before compression). */
export interface TraceChunk {
  v: typeof TRACE_FORMAT_VERSION;
  /** `SimResult.startedAt` of the run. */
  run: string;
  /** Number of the chunk in the run, from 0. */
  seq: number;
  /** The last chunk of the run. */
  final: boolean;
  /** Pointer movement was dropped in this chunk or before it (the run limit). */
  truncated?: true;
  head?: TraceHead;
  t0: number;
  x0: number;
  y0: number;
  s: string[];
  dt: number[];
  k: number[];
  x: number[];
  y: number[];
  a: number[];
  b: number[];
  c: number[];
  f: number[];
}

/** A chunk ready to send: compressed or not. */
export interface TraceWireChunk {
  run: string;
  seq: number;
  final: boolean;
  truncated: boolean;
  enc: "gzip" | "json";
  /** Base64 of the gzip bytes, or the JSON text itself. */
  body: string;
}

/** A chunk being filled: events go in, {@link ChunkBuilder.build} gives the JSON. */
export class ChunkBuilder {
  private readonly strings = new Map<string, number>();
  private readonly chunk: TraceChunk;
  private lastT = 0;
  private lastX = 0;
  private lastY = 0;
  private pointerSeen = false;
  private bytes = 0;

  /**
   * @param run `SimResult.startedAt` of the run.
   * @param seq Number of the chunk.
   * @param head The header (chunk 0 only).
   */
  constructor(run: string, seq: number, head?: TraceHead) {
    this.chunk = { v: TRACE_FORMAT_VERSION, run, seq, final: false, t0: 0, x0: 0, y0: 0, s: [], dt: [], k: [], x: [], y: [], a: [], b: [], c: [], f: [] };
    if (head) this.chunk.head = head;
    this.bytes = JSON.stringify(this.chunk).length;
  }

  /** Number of events in the chunk. */
  get size(): number {
    return this.chunk.k.length;
  }

  /** An estimate of the chunk's JSON length, kept as events go in. */
  get estimate(): number {
    return this.bytes;
  }

  private str(value: string): number {
    let i = this.strings.get(value);
    if (i === undefined) {
      i = this.chunk.s.length;
      this.chunk.s.push(value);
      this.strings.set(value, i);
      this.bytes += JSON.stringify(value).length + 1;
    }
    return i;
  }

  private param(kind: number, value: number | string | undefined, strings: ReadonlySet<number>): number {
    if (strings.has(kind)) return typeof value === "string" ? this.str(value) : -1;
    return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 0;
  }

  /**
   * Add an event.
   *
   * @param e The event; times must not go back.
   * @returns How many bytes the event added to the estimate.
   */
  add(e: TraceEvent): number {
    const before = this.bytes;
    const kind = TRACE_KIND[e.kind];
    const t = Math.max(0, Math.round(e.t));
    const c = this.chunk;
    if (c.k.length === 0) {
      c.t0 = t;
      this.lastT = t;
    }
    let dx = 0;
    let dy = 0;
    if (POINTER_KINDS.has(kind)) {
      const x = Math.round(e.x ?? 0);
      const y = Math.round(e.y ?? 0);
      if (!this.pointerSeen) {
        c.x0 = x;
        c.y0 = y;
        this.lastX = x;
        this.lastY = y;
        this.pointerSeen = true;
      }
      dx = x - this.lastX;
      dy = y - this.lastY;
      this.lastX = x;
      this.lastY = y;
    }
    const row = [
      Math.max(0, t - this.lastT),
      kind,
      dx,
      dy,
      this.param(kind, e.a, STRING_A),
      this.param(kind, e.b, STRING_B),
      typeof e.c === "number" && Number.isFinite(e.c) ? Math.round(e.c) : 0,
      e.outside ? TRACE_FLAG.outside : 0,
    ];
    this.lastT = Math.max(this.lastT, t);
    c.dt.push(row[0]);
    c.k.push(row[1]);
    c.x.push(row[2]);
    c.y.push(row[3]);
    c.a.push(row[4]);
    c.b.push(row[5]);
    c.c.push(row[6]);
    c.f.push(row[7]);
    for (const n of row) this.bytes += String(n).length + 1;
    return this.bytes - before;
  }

  /**
   * The chunk's JSON object.
   *
   * @param final The last chunk of the run.
   * @param truncated Movement was dropped by the run limit.
   * @returns The chunk.
   */
  build(final: boolean, truncated: boolean): TraceChunk {
    const out: TraceChunk = { ...this.chunk, final };
    if (truncated) out.truncated = true;
    return out;
  }
}

/** A decoded event: absolute time and position, strings resolved. */
export interface DecodedTraceEvent {
  t: number;
  kind: TraceKindName;
  x: number;
  y: number;
  a: number | string | null;
  b: number | string | null;
  c: number;
  outside: boolean;
}

const KIND_NAMES: ReadonlyMap<number, TraceKindName> = new Map(
  (Object.keys(TRACE_KIND) as TraceKindName[]).map((name) => [TRACE_KIND[name], name]),
);

/**
 * Decode a chunk's columns back into events.
 *
 * @param chunk A chunk as JSON.
 * @returns Its events in order; unknown kinds are skipped.
 */
export function decodeTraceChunk(chunk: TraceChunk): DecodedTraceEvent[] {
  const out: DecodedTraceEvent[] = [];
  let t = chunk.t0;
  let x = chunk.x0;
  let y = chunk.y0;
  let pointerSeen = false;
  for (let i = 0; i < chunk.k.length; i++) {
    t = i === 0 ? chunk.t0 : t + chunk.dt[i];
    const code = chunk.k[i];
    const kind = KIND_NAMES.get(code);
    if (POINTER_KINDS.has(code)) {
      if (!pointerSeen) {
        pointerSeen = true;
        x = chunk.x0 + chunk.x[i];
        y = chunk.y0 + chunk.y[i];
      } else {
        x += chunk.x[i];
        y += chunk.y[i];
      }
    }
    if (!kind) continue;
    const str = (v: number) => (v >= 0 && v < chunk.s.length ? chunk.s[v] : null);
    out.push({
      t,
      kind,
      x: POINTER_KINDS.has(code) ? x : 0,
      y: POINTER_KINDS.has(code) ? y : 0,
      a: STRING_A.has(code) ? str(chunk.a[i]) : chunk.a[i],
      b: STRING_B.has(code) ? str(chunk.b[i]) : chunk.b[i],
      c: chunk.c[i],
      outside: (chunk.f[i] & TRACE_FLAG.outside) !== 0,
    });
  }
  return out;
}

/** Base64 of bytes, without `Buffer` (the browser and the SCORM package have none). */
export function toBase64(bytes: Uint8Array): string {
  let bin = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(bin);
}

/** Bytes of base64. */
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** A stream of one block of bytes (not `Blob.stream()`: older browsers and jsdom lack it). */
function streamOf(bytes: Uint8Array<ArrayBuffer>): ReadableStream<BufferSource> {
  return new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

/** Read a stream whole into bytes. */
async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    length += value.length;
  }
  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Is the browser's gzip stream there? */
export function canCompress(): boolean {
  return typeof CompressionStream === "function" && typeof ReadableStream === "function";
}

/**
 * Make a chunk ready to send: gzip and base64 when the browser can, the JSON text otherwise (П2-4).
 *
 * @param chunk The chunk.
 * @param compress Override of {@link canCompress} (tests).
 * @returns The wire chunk.
 */
export async function encodeTraceChunk(chunk: TraceChunk, compress = canCompress()): Promise<TraceWireChunk> {
  const text = JSON.stringify(chunk);
  const base = { run: chunk.run, seq: chunk.seq, final: chunk.final, truncated: chunk.truncated === true };
  if (!compress) return { ...base, enc: "json", body: text };
  try {
    const input = streamOf(new TextEncoder().encode(text)).pipeThrough(new CompressionStream("gzip"));
    return { ...base, enc: "gzip", body: toBase64(await readAll(input as ReadableStream<Uint8Array>)) };
  } catch {
    return { ...base, enc: "json", body: text };
  }
}

/**
 * Read a wire chunk back into JSON (tests and step П6). Gzip needs `DecompressionStream`.
 *
 * @param wire The wire chunk.
 * @returns The chunk.
 */
export async function decodeTraceWire(wire: Pick<TraceWireChunk, "enc" | "body">): Promise<TraceChunk> {
  if (wire.enc === "json") return JSON.parse(wire.body) as TraceChunk;
  const input = streamOf(fromBase64(wire.body)).pipeThrough(new DecompressionStream("gzip"));
  const bytes = await readAll(input as ReadableStream<Uint8Array>);
  return JSON.parse(new TextDecoder().decode(bytes)) as TraceChunk;
}
