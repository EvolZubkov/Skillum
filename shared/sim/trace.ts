/**
 * @module shared/sim/trace
 * @description The recording module of the scenario player (steps П2 and П5, v2-design.md, 3.2–3.4;
 * PLAN_sim_trace.md, П2-1, П2-2, П2-6). It writes the participant's raw input into chunks of
 * `shared/sim/trace-codec` and hands each ready chunk to the host, which sends it: the web by its own route, the
 * SCORM package by telemetry. The trace never decides anything in grading and never goes into
 * `cmi.suspend_data`.
 *
 * Two layers: {@link TraceRecorder} — limits, thinning of movement, chunks every 10 s and on demand, the order
 * of sends; {@link attachTraceInput} — the document listeners that turn DOM events into trace events in scene px.
 * The player owns both: it knows the scene, its scale and the run's clock; a host only gives `send`.
 */
import {
  ChunkBuilder,
  TRACE_CHUNK_LIMIT_BYTES,
  TRACE_MOD,
  TRACE_RUN_LIMIT_BYTES,
  encodeTraceChunk,
  type TraceEvent,
  type TraceHead,
  type TracePanelAction,
  type TraceWireChunk,
} from "./trace-codec";

/** Pointer movement is written no more often than this (v2-design.md, 3.2). */
export const TRACE_MOVE_MS = 50;

/** …and no finer than this many scene px. */
export const TRACE_MOVE_PX = 4;

/** A chunk goes out after this much time with events in it (v2-design.md, 3.3). */
export const TRACE_CHUNK_MS = 10_000;

/** What the host gives the player to have the trace written (PlayerOptions.trace). */
export interface PlayerTraceOptions {
  /** A ready chunk; called in order, never concurrently with itself. Failures are the host's to swallow. */
  send(chunk: TraceWireChunk): void;
  /** The host showed the rules window before the run (the header's `rules`). */
  rulesShown?: boolean;
}

/** Options of a recorder. */
export interface TraceRecorderOptions {
  /** `SimResult.startedAt` of the run. */
  run: string;
  head: TraceHead;
  /** Ms since the run started. */
  now: () => number;
  send: (chunk: TraceWireChunk) => void;
  /** Overrides for tests. */
  runLimit?: number;
  chunkLimit?: number;
  chunkMs?: number;
  compress?: boolean;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

/**
 * Collects the events of one run into chunks and sends them in order.
 */
export class TraceRecorder {
  private builder: ChunkBuilder;
  private seq = 0;
  private total = 0;
  private truncated = false;
  private closed = false;
  private lastMove: { t: number; x: number; y: number } | null = null;
  private timer: unknown = null;
  private queue: Promise<void> = Promise.resolve();
  private readonly runLimit: number;
  private readonly chunkLimit: number;
  private readonly chunkMs: number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (id: unknown) => void;

  constructor(private readonly options: TraceRecorderOptions) {
    this.runLimit = options.runLimit ?? TRACE_RUN_LIMIT_BYTES;
    this.chunkLimit = options.chunkLimit ?? TRACE_CHUNK_LIMIT_BYTES;
    this.chunkMs = options.chunkMs ?? TRACE_CHUNK_MS;
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = options.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
    this.builder = new ChunkBuilder(options.run, 0, options.head);
    this.total = this.builder.estimate;
  }

  /** The run's trace reached its limit and movement is no longer written. */
  get isTruncated(): boolean {
    return this.truncated;
  }

  /** The final chunk went out; nothing more is written. */
  get isClosed(): boolean {
    return this.closed;
  }

  /**
   * Write an event at the current time.
   *
   * @param e The event without its time.
   */
  record(e: Omit<TraceEvent, "t">): void {
    if (this.closed) return;
    const t = this.options.now();
    if (e.kind === "move") {
      if (this.truncated) return;
      const x = e.x ?? 0;
      const y = e.y ?? 0;
      const last = this.lastMove;
      if (last && (t - last.t < TRACE_MOVE_MS || Math.max(Math.abs(x - last.x), Math.abs(y - last.y)) < TRACE_MOVE_PX)) return;
      this.lastMove = { t, x, y };
    }
    if (e.kind === "move" && this.total >= this.runLimit) {
      this.truncated = true;
      return;
    }
    const added = this.builder.add({ ...e, t });
    this.total += added;
    if (this.total >= this.runLimit) this.truncated = true;
    if (this.builder.estimate >= this.chunkLimit) this.flush(false);
    else if (this.timer === null) this.timer = this.setTimer(() => { this.timer = null; this.flush(false); }, this.chunkMs);
  }

  /** Shortcut for a panel action. */
  panel(action: TracePanelAction): void {
    this.record({ kind: "panel", a: action });
  }

  /**
   * Send what is collected. An empty non-final chunk is not sent.
   *
   * @param final The last chunk of the run: after it the recorder writes nothing.
   */
  flush(final: boolean): void {
    if (this.closed) return;
    if (this.timer !== null) {
      this.clearTimer(this.timer);
      this.timer = null;
    }
    if (!final && this.builder.size === 0) return;
    const chunk = this.builder.build(final, this.truncated);
    this.seq += 1;
    this.builder = new ChunkBuilder(this.options.run, this.seq);
    this.total += this.builder.estimate;
    if (final) this.closed = true;
    const send = this.options.send;
    const compress = this.options.compress;
    // Encoding is async (CompressionStream); the chain keeps chunks in order.
    this.queue = this.queue
      .then(() => encodeTraceChunk(chunk, compress))
      .then((wire) => { try { send(wire); } catch { /* the host's failure never stops the run */ } })
      .catch(() => undefined);
  }

  /** Resolves when every chunk flushed so far was handed to `send` (tests, page hide). */
  settled(): Promise<void> {
    return this.queue;
  }
}

/** What {@link attachTraceInput} needs from the player. */
export interface TraceInputHost {
  doc: Document;
  /** The scene canvas (scaled by CSS transform). */
  canvas: HTMLElement;
  /** Current scale of the scene: CSS px per scene px. */
  scale: () => number;
  /** The field id of an input of the player, or `null`. */
  fieldOf: (el: EventTarget | null) => string | null;
  /** The player's own root: events outside it (the host page) are not written. */
  shell: HTMLElement;
  recorder: TraceRecorder;
}

/** Modifier bits of a key event. */
function mods(e: KeyboardEvent | MouseEvent): number {
  return (e.shiftKey ? TRACE_MOD.shift : 0) | (e.ctrlKey ? TRACE_MOD.ctrl : 0) | (e.altKey ? TRACE_MOD.alt : 0) | (e.metaKey ? TRACE_MOD.meta : 0);
}

/**
 * Listen to the document and write the participant's input (v2-design.md, 3.2). Coordinates are scene px;
 * a pointer event off the scene carries `outside` and window CSS px. Hover over zones is not written (it
 * follows from the trajectory and the geometry).
 *
 * @param host The player's parts.
 * @returns Removes the listeners.
 */
export function attachTraceInput(host: TraceInputHost): () => void {
  const { doc, canvas, recorder } = host;
  const view = doc.defaultView;
  const offs: Array<() => void> = [];
  const on = <K extends keyof DocumentEventMap>(target: Document | Window, type: K, fn: (e: DocumentEventMap[K]) => void): void => {
    const listener = fn as EventListener;
    target.addEventListener(type, listener, true);
    offs.push(() => target.removeEventListener(type, listener, true));
  };
  const inPlayer = (e: Event): boolean => {
    const path = typeof e.composedPath === "function" ? e.composedPath() : [];
    return path.length ? path.includes(host.shell) : host.shell.contains(e.target as Node);
  };
  const point = (e: MouseEvent): { x: number; y: number; outside: boolean } => {
    const r = canvas.getBoundingClientRect();
    const s = host.scale() || 1;
    const inside = e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom;
    if (inside) return { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s, outside: false };
    return { x: e.clientX, y: e.clientY, outside: true };
  };
  const pointer = (kind: "move" | "down" | "up" | "click" | "dblclick" | "contextmenu") => (e: MouseEvent) => {
    if (!inPlayer(e)) return;
    const p = point(e);
    recorder.record({ kind, x: p.x, y: p.y, outside: p.outside, ...(kind === "down" || kind === "up" ? { a: e.button } : {}), c: mods(e) });
  };
  on(doc, "mousemove", pointer("move"));
  on(doc, "mousedown", pointer("down"));
  on(doc, "mouseup", pointer("up"));
  on(doc, "click", pointer("click"));
  on(doc, "dblclick", pointer("dblclick"));
  on(doc, "contextmenu", pointer("contextmenu"));
  on(doc, "wheel", (e) => {
    if (!inPlayer(e)) return;
    const p = point(e);
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? (view?.innerHeight ?? 800) : 1;
    recorder.record({ kind: "wheel", x: p.x, y: p.y, outside: p.outside, a: e.deltaY * unit, b: e.deltaX * unit, c: mods(e) });
  });
  const key = (kind: "keydown" | "keyup") => (e: KeyboardEvent) => {
    recorder.record({ kind, a: e.code || "", b: e.key || "", c: mods(e) });
  };
  on(doc, "keydown", key("keydown"));
  on(doc, "keyup", key("keyup"));
  on(doc, "input", (e) => {
    const field = host.fieldOf(e.target);
    if (field === null) return;
    recorder.record({ kind: "value", a: field, b: (e.target as HTMLInputElement).value ?? "" });
  });
  for (const kind of ["paste", "copy", "cut"] as const) {
    on(doc, kind, (e) => {
      if (!inPlayer(e)) return;
      const field = host.fieldOf(e.target);
      recorder.record({ kind, ...(field !== null ? { a: field } : {}) });
    });
  }
  on(doc, "compositionstart", (e) => {
    const field = host.fieldOf(e.target);
    if (field !== null) recorder.record({ kind: "compositionstart", a: field });
  });
  on(doc, "compositionend", (e) => {
    const field = host.fieldOf(e.target);
    if (field !== null) recorder.record({ kind: "compositionend", a: field, b: (e as CompositionEvent).data ?? "" });
  });
  on(doc, "focusin", (e) => {
    const field = host.fieldOf(e.target);
    if (field !== null) recorder.record({ kind: "focus", a: field });
  });
  on(doc, "focusout", (e) => {
    const field = host.fieldOf(e.target);
    if (field !== null) recorder.record({ kind: "blur", a: field });
  });
  on(doc, "visibilitychange", () => {
    if (doc.visibilityState === "hidden") {
      recorder.record({ kind: "hidden" });
      // A hidden tab may never come back: what is collected goes now (П2-6).
      recorder.flush(false);
    } else {
      recorder.record({ kind: "visible" });
    }
  });
  on(doc, "fullscreenchange", () => {
    recorder.record({ kind: doc.fullscreenElement ? "fullscreenEnter" : "fullscreenExit" });
  });
  if (view) {
    on(view, "pagehide" as keyof DocumentEventMap, () => recorder.flush(false));
  }
  return () => offs.forEach((off) => off());
}

/**
 * The header of a run's trace from the browser and the device played (v2-design.md, 3.2, «Шапка»).
 *
 * @param doc The player's document.
 * @param run What the player knows of the run.
 * @returns The header.
 */
export function traceHead(
  doc: Document,
  run: { startedAt: string; device: string; deviceType: string; stage: { w: number; h: number }; rules: boolean },
): TraceHead {
  const view = doc.defaultView;
  const media = (q: string): boolean => {
    try {
      return view?.matchMedia?.(q).matches === true;
    } catch {
      return false;
    }
  };
  const pointer = media("(pointer: fine)") ? "fine" : media("(pointer: coarse)") ? "coarse" : "none";
  return {
    startedAt: run.startedAt,
    device: run.device,
    deviceType: run.deviceType,
    stage: { w: Math.round(run.stage.w), h: Math.round(run.stage.h) },
    screen: { w: view?.screen?.width ?? 0, h: view?.screen?.height ?? 0 },
    window: { w: view?.innerWidth ?? 0, h: view?.innerHeight ?? 0 },
    dpr: view?.devicePixelRatio ?? 1,
    pointer,
    hover: media("(hover: hover)"),
    language: view?.navigator?.language ?? "",
    rules: run.rules,
  };
}

/**
 * The state key of a scene: its visible elements, sorted and comma-joined (v2-design.md, 3.1).
 *
 * @param elements Ids of the scene's elements.
 * @param visible Is an element visible now.
 * @returns The key.
 */
export function traceStateKey(elements: readonly string[], visible: (id: string) => boolean): string {
  return elements.filter(visible).sort().join(",");
}
