/**
 * @module features/sim-editor/recording/import-upload
 * @description The upload of the frames of an import, plan of the recording import, stage И2, task Р18 (decision 7;
 * cards 19.47, 19.48): the frames the scenes take go to the media library one request each, as a batch of
 * screenshots does, and nothing is created until the last one is stored.
 *
 * - **Which frames.** The image of each scene of the plan and the cut of each fragment by its frame (stage И3, task
 *   Р23): candidates, skipped frames, the frames of a scrolled list and a fragment that is a hidden element of the
 *   scenario already are not uploaded. A cut stored by an attempt before with another size is cut and sent again.
 * - **Weight** (decision 7). The limits of the scenario format stay: 2 MB and 3840 px. A PNG up to 2 MB goes as it is;
 *   a heavier one is compressed to lossless WebP; still heavier — to WebP with losses, quality 90 and lower by 5 down
 *   to 70: «сжат с потерями». A frame that does not fit even at 70, or is wider or taller than 3840 px, is not
 *   uploaded, and the import goes on without its scenes.
 * - **Tiles** (stage И4, task Р27): the panorama of each wheel series is cut into tiles that go in the same batch,
 *   after the frames, under keys below zero and named after the element («Элемент 001 · 1»); tiles stored by an
 *   attempt before for another stitch of their series are cut and sent again.
 * - **A failure of the server** (card 19.48). The upload stops at the frame, the scenario stays as it was; «Повторить»
 *   goes on from it, the frames already stored are not sent again.
 *
 * The decoder, the encoder and the storage are injected: jsdom has neither a canvas nor a server.
 */
import { MAX_IMAGE_BYTES, MAX_IMAGE_SIDE, megabytes } from "@shared/sim/limits";
import type { DecodedImage } from "@/features/questions/scenario/compress-image";
import { cropPixels } from "../fragment/cut";
import { pngFile } from "../fragment/encode";
import type { Pixels, Rect } from "./compare";
import type { StoredFrame } from "./import-apply";
import type { ImportPlan } from "./plan";

/** How long a frame may take to store, ms (card 19.48). */
export const UPLOAD_TIMEOUT_MS = 30_000;

/** The qualities of the WebP with losses, from the best (decision 7). */
export const LOSSY_QUALITIES = [0.9, 0.85, 0.8, 0.75, 0.7] as const;

/** Decoding a frame and encoding it as WebP: the browser's by default, a stand-in in tests. */
export interface FrameCodec {
  decode(bytes: Uint8Array): Promise<DecodedImage>;
  /** WebP of a quality, 1 — without losses; null — the browser cannot encode WebP. */
  encode(image: DecodedImage, quality: number): Promise<Blob | null>;
}

/** The browser's codec: `createImageBitmap` and a canvas. */
export const browserFrameCodec: FrameCodec = {
  async decode(bytes) {
    const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: "image/png" }));
    return { width: bitmap.width, height: bitmap.height, source: bitmap, close: () => bitmap.close() };
  },
  async encode(image, quality) {
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(image.source, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    return blob && blob.type === "image/webp" ? blob : null;
  },
};

/** How a frame was compressed. */
export type Compression =
  | { kind: "none"; png: number }
  | { kind: "lossless"; png: number; size: number }
  /** `lossless` — the size of the lossless WebP, null when the browser could not make it. */
  | { kind: "lossy"; png: number; lossless: number | null; quality: number; size: number };

/** What became of a frame before it is stored. */
export type PreparedFrame =
  | { ok: true; file: File; w: number; h: number; compression: Compression }
  | { ok: false; reason: string };

/** The limit of the weight, as the banners word it: «2 МБ». */
const LIMIT = megabytes(MAX_IMAGE_BYTES).replace(",0", "");

/**
 * Prepares a frame for the media library (decision 7).
 *
 * @param frame - The number of the frame: the file is «Кадр N».
 * @param bytes - Its PNG.
 * @param codec - The decoder and the encoder.
 * @param name - The name of the file without extension, when it is not a frame: a tile (task Р27).
 * @returns The file to store, or why it is not uploaded.
 */
export async function prepareFrame(
  frame: number, bytes: Uint8Array, codec: FrameCodec, name = `Кадр ${frame}`,
): Promise<PreparedFrame> {
  let image: DecodedImage;
  try {
    image = await codec.decode(bytes);
  } catch {
    return { ok: false, reason: "Кадр не читается" };
  }
  try {
    const { width: w, height: h } = image;
    if (w > MAX_IMAGE_SIDE) return { ok: false, reason: `Шире ${MAX_IMAGE_SIDE} px` };
    if (h > MAX_IMAGE_SIDE) return { ok: false, reason: `Выше ${MAX_IMAGE_SIDE} px` };
    const png = bytes.length;
    const webp = (blob: Blob) => new File([blob], `${name}.webp`, { type: "image/webp" });
    if (png <= MAX_IMAGE_BYTES) {
      return { ok: true, file: new File([bytes as BlobPart], `${name}.png`, { type: "image/png" }), w, h,
        compression: { kind: "none", png } };
    }
    const lossless = await codec.encode(image, 1);
    if (lossless && lossless.size <= MAX_IMAGE_BYTES) {
      return { ok: true, file: webp(lossless), w, h, compression: { kind: "lossless", png, size: lossless.size } };
    }
    for (const quality of LOSSY_QUALITIES) {
      const blob = await codec.encode(image, quality);
      if (!blob) break;
      if (blob.size <= MAX_IMAGE_BYTES) {
        return { ok: true, file: webp(blob), w, h,
          compression: { kind: "lossy", png, lossless: lossless?.size ?? null, quality, size: blob.size } };
      }
    }
    return { ok: false, reason: `Тяжелее ${LIMIT} и в WebP качества ${Math.round(LOSSY_QUALITIES.at(-1)! * 100)}` };
  } finally {
    image.close?.();
  }
}

/**
 * The frames an import uploads, in the order of the pass: the images of the scenes and the frames of the fragments.
 *
 * @param plan - The plan.
 * @param order - The frames in the order of the pass.
 * @returns The frame ids.
 */
export function framesToUpload(plan: ImportPlan, order: readonly number[]): number[] {
  const need = new Set<number>([
    ...plan.scenes.map((s) => s.image),
    ...plan.elements.filter((e) => e.kind === "layer" && !e.existing).map((e) => e.image ?? e.source),
  ]);
  return order.filter((f) => need.has(f));
}

/**
 * The state of an attempt before without the cuts whose frame the author changed since: they are cut again.
 *
 * @param before - The state of the attempt before, if any.
 * @param cuts - The frames of the fragments now, by frame.
 * @returns The state to go on from.
 */
export function keepCuts(before: UploadState | null, cuts: ReadonlyMap<number, Rect>): UploadState | null {
  if (!before) return null;
  const stale = [...before.stored].filter(([f, x]) => {
    const r = cuts.get(f);
    return r !== undefined && (x.w !== r.w || x.h !== r.h);
  }).map(([f]) => f);
  if (!stale.length) return before;
  const stored = new Map(before.stored);
  const compression = new Map(before.compression);
  for (const f of stale) {
    stored.delete(f);
    compression.delete(f);
  }
  return { ...before, stored, compression };
}

/**
 * The state of an attempt before without the tiles of the series whose stitch changed since (task Р27).
 *
 * @param before - The state of the attempt before, if any.
 * @param stale - Whether the tile under a key is of another stitch now.
 * @returns The state to go on from.
 */
export function dropStale(before: UploadState | null, stale: (key: number) => boolean): UploadState | null {
  if (!before) return null;
  const keys = [...before.stored.keys()].filter(stale);
  if (!keys.length) return before;
  const stored = new Map(before.stored);
  const compression = new Map(before.compression);
  for (const k of keys) {
    stored.delete(k);
    compression.delete(k);
  }
  return { ...before, stored, compression };
}

/**
 * The cut of a fragment as a PNG (task Р23): the pixels of its frame copied out, as the dialog of a fragment does.
 *
 * @param px - The pixels of the frame.
 * @param rect - The frame of the fragment.
 * @returns The PNG, or null when the browser does not encode it.
 */
export async function cutPng(px: Pixels, rect: Rect): Promise<Uint8Array | null> {
  const file = await pngFile(cropPixels(px, rect), "cut");
  return file ? new Uint8Array(await file.arrayBuffer()) : null;
}

/** Where a frame of the upload is. */
export type FrameStatus = "waiting" | "loading" | "done" | "lossy" | "failed" | "refused";

/** The state of the upload. */
export interface UploadState {
  /** The frames to upload, in order. */
  frames: readonly number[];
  status: ReadonlyMap<number, FrameStatus>;
  stored: ReadonlyMap<number, StoredFrame>;
  compression: ReadonlyMap<number, Compression>;
  /** Frames not uploaded by their weight or size, with the reason: their scenes are not made. */
  refused: ReadonlyMap<number, string>;
  /** The frame the server failed on, with the reason; the upload stopped there. */
  error: { frame: number; text: string } | null;
  /** The frame on its way. */
  current: number | null;
  /** The names of what is not a frame — the tiles of the panoramas (task Р27); a frame is «Кадр N». */
  names?: ReadonlyMap<number, string>;
}

/**
 * How the upload names a key: a tile by its name, a frame «Кадр N».
 *
 * @param s - The upload.
 * @param key - The key.
 * @returns The name.
 */
export const uploadName = (s: Pick<UploadState, "names">, key: number): string => s.names?.get(key) ?? `Кадр ${key}`;

/**
 * The state of an upload that begins, the frames stored before kept.
 *
 * @param frames - The frames to upload.
 * @param before - The state of the attempt before, if any.
 * @param names - The names of the tiles among them (task Р27).
 * @returns The state.
 */
export function startUpload(
  frames: readonly number[], before: UploadState | null = null, names?: ReadonlyMap<number, string>,
): UploadState {
  const stored = new Map<number, StoredFrame>();
  const compression = new Map<number, Compression>();
  const status = new Map<number, FrameStatus>();
  for (const f of frames) {
    const got = before?.stored.get(f);
    const c = before?.compression.get(f);
    if (got) {
      stored.set(f, got);
      if (c) compression.set(f, c);
      status.set(f, c?.kind === "lossy" ? "lossy" : "done");
    } else {
      status.set(f, "waiting");
    }
  }
  return { frames, status, stored, compression, refused: new Map(), error: null, current: null,
    ...(names?.size ? { names } : {}) };
}

/** How the frames are read, prepared and stored. */
export interface UploadDeps {
  /** The PNG of a frame, null when the recording does not have it. */
  read: (frame: number) => Promise<Uint8Array | null>;
  prepare: (frame: number, bytes: Uint8Array) => Promise<PreparedFrame>;
  /** Stores a file and returns its address. */
  store: (file: File) => Promise<string>;
  timeoutMs?: number;
  /** The author cancelled the upload. */
  cancelled?: () => boolean;
}

/** Why a store failed, as the banner of card 19.48 says it. */
export function failureText(e: unknown, timeoutMs: number): string {
  const msg = e instanceof Error ? e.message : "";
  if (msg === "timeout") return `Сервер не ответил за ${Math.round(timeoutMs / 1000)} с`;
  const http = /^HTTP (\d+)$/.exec(msg);
  if (http) return `Сервер ответил ошибкой ${http[1]}`;
  return "Нет связи с сервером";
}

/** A promise that rejects with `timeout` after a time. */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/**
 * Uploads the frames not yet stored, one request each; stops at the first failure of the server.
 *
 * @param state - The state to go on from.
 * @param deps - Reading, preparing and storing.
 * @param onState - Gets every new state.
 * @returns The last state: no `error` and no frame waiting — done.
 */
export async function runUpload(
  state: UploadState,
  deps: UploadDeps,
  onState: (s: UploadState) => void,
): Promise<UploadState> {
  const timeoutMs = deps.timeoutMs ?? UPLOAD_TIMEOUT_MS;
  let s: UploadState = { ...state, error: null };
  const set = (patch: Partial<UploadState>, frame?: number, st?: FrameStatus) => {
    const status = frame !== undefined && st ? new Map(s.status).set(frame, st) : s.status;
    s = { ...s, ...patch, status };
    onState(s);
  };
  for (const frame of s.frames) {
    if (deps.cancelled?.()) break;
    if (s.stored.has(frame) || s.refused.has(frame)) continue;
    set({ current: frame }, frame, "loading");
    const bytes = await deps.read(frame);
    if (!bytes) {
      set({ current: null, refused: new Map(s.refused).set(frame, "Кадра нет в записи") }, frame, "refused");
      continue;
    }
    const prepared = await deps.prepare(frame, bytes);
    if (!prepared.ok) {
      set({ current: null, refused: new Map(s.refused).set(frame, prepared.reason) }, frame, "refused");
      continue;
    }
    let file: string;
    try {
      file = await within(deps.store(prepared.file), timeoutMs);
    } catch (e) {
      set({ current: null, error: { frame, text: failureText(e, timeoutMs) } }, frame, "failed");
      return s;
    }
    if (deps.cancelled?.()) break;
    set({
      current: null,
      stored: new Map(s.stored).set(frame, { file, w: prepared.w, h: prepared.h }),
      compression: new Map(s.compression).set(frame, prepared.compression),
    }, frame, prepared.compression.kind === "lossy" ? "lossy" : "done");
  }
  return s;
}

/** Whether an upload is over: every frame stored or refused. */
export const uploadDone = (s: UploadState) => !s.error && s.frames.every((f) => s.stored.has(f) || s.refused.has(f));

/**
 * The line over the progress (cards 19.47, 19.48): «Загрузка кадров: 5 из 6 · Кадр 8» while it goes, «Загрузка
 * остановлена: 4 из 6 · Кадр 7 не загружен» after a failure.
 *
 * @param s - The state.
 * @returns The line, the share done 0–100 and the count of the frames compressed with losses.
 */
export function uploadLine(s: UploadState): { text: string; pct: number; lossy: number } {
  const done = s.frames.filter((f) => s.stored.has(f) || s.refused.has(f)).length;
  const total = s.frames.length;
  const lossy = [...s.compression.values()].filter((c) => c.kind === "lossy").length;
  const pct = total ? Math.round((done / total) * 100) : 100;
  if (s.error) {
    return { text: `Загрузка остановлена: ${done} из ${total} · ${uploadName(s, s.error.frame)} не загружен`, pct,
      lossy };
  }
  const now = s.current !== null ? ` · ${uploadName(s, s.current)}` : "";
  return { text: `Загрузка кадров: ${done} из ${total}${now}`, pct, lossy };
}

/** A size as the banners write it: «2,3 МБ», «640 КБ». */
export function weight(bytes: number): string {
  return bytes >= 1024 * 1024 ? megabytes(bytes) : `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}
