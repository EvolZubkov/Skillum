/**
 * @module features/sim-editor/recording/analyse
 * @description The analysis of an opened recording before the import window opens, plan of the recording import,
 * stage И2, task Р14 (decision 3, card 19.5): the pass, the roles of the frames and the drafts of the actions, with
 * the progress of each stage, its time left and a cancel. Nothing leaves the browser and nothing touches the scenario.
 *
 * - **Stages.** Unpacking is done when the archive opened (`./archive`). The scroll is stitched first, since the roles
 *   need to know which frames are scroll (`./roles`): the wheel series checked so far are the measure. The frames are
 *   compared while the roles are assigned: each frame is decoded once in the order of the pass, so the count of
 *   decoded frames is the progress. The buttons are searched by the image while the actions are drafted
 *   (`./actions`): the frames with a click in them are the measure. A stage the recording has nothing for — no wheel
 *   series, no clicks — is not shown (card 19.5).
 * - **Pixels.** A decoded frame of 1920 × 1200 holds 9 MB: the analysis keeps the few last ones, not all of them.
 * - **Cancel.** The signal is checked at every frame the analysis asks for; a cancelled run ends with
 *   {@link AnalysisCancelled} and leaves no trace.
 * - **Failure.** A frame the browser could not find memory for ends the run with the number of the frame (card 19.5):
 *   «Не удалось разобрать запись: не хватило памяти браузера на кадр 87».
 */
import { draftActions, type Actions } from "./actions";
import type { RecordingArchive } from "./archive";
import type { Fingerprint, Pixels, Rect } from "./compare";
import {
  assignRoles, wheelSeriesCount, type ExistingScene, type RoleChoice, type Roles, type SeriesEdit,
} from "./roles";
import type { Recording } from "./schema";
import { passageOf, type Passage } from "./visits";

/** How many decoded frames the analysis keeps at once. */
export const PIXEL_CACHE = 6;

/** The time after which the window «Разбор записи» shows (card 19.5, decided 2026-12-25). */
export const PARSING_DIALOG_DELAY_MS = 1000;

/** A stage of the analysis, as the window «Разбор записи» names it. */
export type StageKey = "unpack" | "stitch" | "compare" | "buttons";

/** The progress of a stage. */
export interface StageProgress {
  key: StageKey;
  /** Done so far and the whole; one of one for unpacking. */
  done: number;
  total: number;
  state: "done" | "running" | "waiting";
}

/** The progress of the whole analysis. */
export interface AnalysisProgress {
  stages: StageProgress[];
  /** The share done, 0–1. */
  share: number;
  /** The estimate of the time left, ms; null until there is enough to estimate from. */
  leftMs: number | null;
}

/** The result of the analysis: everything the import window and the plan are made of. */
export interface Analysis {
  archive: RecordingArchive;
  rec: Recording;
  passage: Passage;
  roles: Roles;
  actions: Actions;
  /** The scale of the frames. */
  dpr: number;
  /** The pixels of a frame, decoded again on demand. */
  pixels: (frame: number) => Promise<Pixels | null>;
  /** The fingerprints of the frames, kept for the next run and for the differences the window shows. */
  prints: Map<number, Fingerprint | null>;
  /** The scenes of the scenario the recording goes into. */
  existing?: readonly ExistingScene[];
  /** The roles the author chose, by frame, and the frame used in a scene, by the frame that starts it. */
  choices: ReadonlyMap<number, RoleChoice>;
  images: ReadonlyMap<number, number>;
  /** The scrolled areas the author set, by the frame a wheel series starts on (task Р25). */
  areas: ReadonlyMap<number, Rect>;
  /** The edits of the stitching window, by the frame a wheel series starts on (task Р26). */
  stitches: ReadonlyMap<number, SeriesEdit>;
}

/** The run was cancelled. */
export class AnalysisCancelled extends Error {
  constructor() {
    super("cancelled");
    this.name = "AnalysisCancelled";
  }
}

/** The browser could not find the memory to decode a frame. */
export class AnalysisOutOfMemory extends Error {
  /** The number of the frame. */
  readonly frame: number;

  constructor(frame: number, cause?: unknown) {
    super(`out of memory on frame ${frame}`, { cause });
    this.name = "AnalysisOutOfMemory";
    this.frame = frame;
  }
}

/** Decodes the bytes of a PNG into pixels; throws {@link OutOfMemory} when the browser has no memory for it. */
export type FrameDecoder = (bytes: Uint8Array) => Promise<Pixels | null>;

/** The decoder reports that the browser had no memory for a frame. */
export class OutOfMemory extends Error {
  constructor(cause?: unknown) {
    super("out of memory", { cause });
    this.name = "OutOfMemory";
  }
}

/**
 * Decodes a PNG in the browser exactly, without colour management or premultiplied alpha: the comparison of frames
 * works on the pixels the recorder saved.
 *
 * @param bytes - The PNG.
 * @returns The pixels, or null when the browser does not decode the file.
 */
export async function decodeInBrowser(bytes: Uint8Array): Promise<Pixels | null> {
  let bitmap: ImageBitmap;
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    bitmap = await createImageBitmap(new Blob([copy.buffer], { type: "image/png" }), {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
  } catch (e) {
    if (e instanceof RangeError) throw new OutOfMemory(e);
    return null;
  }
  try {
    const { width, height } = bitmap;
    const canvas = typeof OffscreenCanvas === "function"
      ? new OffscreenCanvas(width, height)
      : Object.assign(document.createElement("canvas"), { width, height });
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    // A context the browser refuses for an image of this size is a lack of memory, not a broken file.
    if (!ctx) throw new OutOfMemory();
    ctx.drawImage(bitmap, 0, 0);
    const img = ctx.getImageData(0, 0, width, height);
    return { data: img.data, width, height };
  } catch (e) {
    if (e instanceof OutOfMemory) throw e;
    throw new OutOfMemory(e);
  } finally {
    bitmap.close();
  }
}

/** The input of {@link analyseRecording}. */
export interface AnalyseInput {
  archive: RecordingArchive;
  /** Cancels the run. */
  signal?: AbortSignal;
  /** Called on every step of the progress. */
  onProgress?: (p: AnalysisProgress) => void;
  /** The decoder; the browser's by default. */
  decode?: FrameDecoder;
  /** The scale for a recording without one (Wayland); `capture.dpr`, else 1, when omitted. */
  dpr?: number;
  /** The scenes of the scenario the recording goes into. */
  existing?: readonly ExistingScene[];
  /** The clock, for the estimate. */
  now?: () => number;
}

/** The shares of the stages in the whole: the comparison decodes every frame, the search only the clicked ones. */
const WEIGHT = { compare: 0.7, buttons: 0.3 } as const;

/**
 * Analyse an opened recording: the pass, the roles, the drafts of the actions.
 *
 * @param input - The archive, the signal, the progress callback and the decoder.
 * @returns The analysis.
 * @throws AnalysisCancelled when the signal fired; AnalysisOutOfMemory when a frame could not be decoded for memory.
 */
export async function analyseRecording(input: AnalyseInput): Promise<Analysis> {
  const { archive, signal } = input;
  const decode = input.decode ?? decodeInBrowser;
  const now = input.now ?? (() => performance.now());
  const rec = archive.description;
  const files = new Map(rec.frames.map((f) => [f.id, f.file]));
  const began = now();

  const clicked = new Set<number>();
  for (const e of rec.events) if (e.type === "click" && e.frame !== undefined) clicked.add(e.frame);

  const passage = passageOf(rec);
  const series = wheelSeriesCount(rec, passage);
  let stitched = 0;
  let stage: "stitch" | "compare" | "buttons" = series ? "stitch" : "compare";
  const seen = { compare: new Set<number>(), buttons: new Set<number>() };
  const totals = { compare: rec.frames.length, buttons: clicked.size };
  const ORDER = ["stitch", "compare", "buttons"] as const;

  const report = () => {
    const part = (k: "compare" | "buttons") => (totals[k] ? Math.min(1, seen[k].size / totals[k]) : 1);
    const share = stage !== "buttons"
      ? WEIGHT.compare * part("compare")
      : WEIGHT.compare + WEIGHT.buttons * part("buttons");
    const spent = now() - began;
    const leftMs = share > 0.02 && spent > 0 ? Math.max(0, (spent / share) * (1 - share)) : null;
    const state = (k: (typeof ORDER)[number]): StageProgress["state"] =>
      k === stage ? "running" : ORDER.indexOf(k) < ORDER.indexOf(stage) ? "done" : "waiting";
    const stages: StageProgress[] = [{ key: "unpack", done: 1, total: 1, state: "done" }];
    if (series) stages.push({ key: "stitch", done: stitched, total: series, state: state("stitch") });
    stages.push({ key: "compare", done: seen.compare.size, total: totals.compare, state: state("compare") });
    if (totals.buttons) {
      stages.push({ key: "buttons", done: seen.buttons.size, total: totals.buttons, state: state("buttons") });
    }
    input.onProgress?.({ stages, share, leftMs });
  };

  // The last decoded frames, the oldest first.
  const cache = new Map<number, Pixels | null>();
  const pixels = async (frame: number): Promise<Pixels | null> => {
    if (signal?.aborted) throw new AnalysisCancelled();
    if (cache.has(frame)) {
      const hit = cache.get(frame)!;
      cache.delete(frame);
      cache.set(frame, hit);
      return hit;
    }
    const file = files.get(frame);
    let px: Pixels | null = null;
    if (file) {
      const bytes = await archive.frame(file);
      if (bytes.ok) {
        try {
          px = await decode(bytes.bytes);
        } catch (e) {
          if (e instanceof OutOfMemory) throw new AnalysisOutOfMemory(frame, e);
          throw e;
        }
      }
    }
    if (signal?.aborted) throw new AnalysisCancelled();
    cache.set(frame, px);
    while (cache.size > PIXEL_CACHE) cache.delete(cache.keys().next().value!);
    // The frames a series decodes are decoded for the comparison too: they count there.
    const into = stage === "buttons" ? "buttons" : "compare";
    if (!seen[into].has(frame) && (into === "compare" || clicked.has(frame))) {
      seen[into].add(frame);
      report();
    }
    return px;
  };

  report();
  const prints = new Map<number, Fingerprint | null>();
  const onStitch = (done: number) => {
    stitched = done;
    if (done === series) stage = "compare";
    report();
  };
  const roles = await assignRoles({ rec, passage, pixels, existing: input.existing, prints, onStitch });
  if (signal?.aborted) throw new AnalysisCancelled();
  stage = "buttons";
  report();
  const dpr = input.dpr ?? rec.capture.dpr ?? 1;
  const actions = await draftActions({ rec, passage, roles, pixels, dpr, existing: input.existing });
  if (signal?.aborted) throw new AnalysisCancelled();
  seen.buttons = new Set(clicked);
  report();
  return {
    archive, rec, passage, roles, actions, dpr, pixels, prints, existing: input.existing,
    choices: new Map(), images: new Map(), areas: new Map(), stitches: new Map(),
  };
}

/**
 * The analysis again after the author changed a role or the frame of a scene (task Р15), the scale of a Wayland
 * recording or the device whose scenes the frames are compared with (task Р17): the fingerprints are reused, only the
 * frames the roles and the drafts look into are decoded.
 *
 * @param prev - The analysis so far.
 * @param change - The author's roles and frames of scenes; the scale and the scenes of the scenario, when changed.
 * @returns The new analysis.
 */
export async function reanalyse(
  prev: Analysis,
  change: {
    choices: ReadonlyMap<number, RoleChoice>;
    images: ReadonlyMap<number, number>;
    /** The scrolled areas the author set (task Р25); absent — the ones of the previous analysis. */
    areas?: ReadonlyMap<number, Rect>;
    /** The edits of the stitching window (task Р26); absent — the ones of the previous analysis. */
    stitches?: ReadonlyMap<number, SeriesEdit>;
    dpr?: number;
    existing?: readonly ExistingScene[] | null;
  },
): Promise<Analysis> {
  const { rec, passage, pixels, prints } = prev;
  const { choices, images } = change;
  const areas = change.areas ?? prev.areas;
  const stitches = change.stitches ?? prev.stitches;
  const dpr = change.dpr ?? prev.dpr;
  const existing = change.existing === undefined ? prev.existing : change.existing ?? undefined;
  const roles = await assignRoles({ rec, passage, pixels, existing, prints, choices, images, areas, stitches });
  const actions = await draftActions({ rec, passage, roles, pixels, dpr, existing });
  return { ...prev, roles, actions, choices, images, areas, stitches, dpr, existing };
}

/** The names of the stages (card 19.5). */
const STAGE_NAME: Record<StageKey, string> = {
  unpack: "Распаковка",
  stitch: "Склейка прокрутки",
  compare: "Сравнение кадров",
  buttons: "Поиск кнопок по изображению",
};

/**
 * The line of a stage under the bar: «Распаковка — готово», «Сравнение кадров — 34 из 120», «… — ждёт».
 *
 * @param s - The stage.
 * @returns The line.
 */
export function stageLine(s: StageProgress): string {
  const what = s.state === "done" ? "готово" : s.state === "waiting" ? "ждёт" : `${s.done} из ${s.total}`;
  return `${STAGE_NAME[s.key]} — ${what}`;
}

/**
 * The line over the bar: «Кадры 34 из 120 · ищем сцены и окна», then «Кнопки 3 из 7 · ищем рамки по изображению».
 *
 * @param p - The progress.
 * @returns The line.
 */
export function progressLine(p: AnalysisProgress): string {
  const running = p.stages.find((s) => s.state === "running");
  if (running?.key === "buttons") return `Кнопки ${running.done} из ${running.total} · ищем рамки по изображению`;
  const c = p.stages.find((s) => s.key === "compare");
  return `Кадры ${c?.done ?? 0} из ${c?.total ?? 0} · ищем сцены и окна`;
}

/**
 * The time left, as the window says it: «осталось около 10 с», «осталось около 2 мин»; nothing until it is known.
 *
 * @param ms - The estimate, or null.
 * @returns The text, or an empty string.
 */
export function leftText(ms: number | null): string {
  if (ms === null) return "";
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `осталось около ${s} с`;
  return `осталось около ${Math.round(s / 60)} мин`;
}
