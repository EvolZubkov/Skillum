/**
 * @module features/sim-editor/start/batch
 * @description A batch of screenshots for a new scenario (cards 2.1 and 2.2, decisions 50, 51, 94):
 * files go in the natural order of their names, each is prepared (a heavy PNG is recompressed to
 * lossless WebP) and stored in the media library, and the ones accepted become scenes by one edit.
 * A refused file makes no scene and no image: it lives only in the upload report, with its reason and
 * the place a file chosen instead of it takes. Pure over injected preparing and storing, so it is
 * tested without a browser or a server.
 */
import type { PreparedImage } from "@/features/questions/scenario/compress-image";
import type { Screenshot } from "../document/commands";
import { naturalCompare } from "../document/ids";

/** How a file is prepared and stored. */
export interface BatchDeps {
  prepare: (file: File) => Promise<PreparedImage>;
  /** Stores the prepared file in the media library and returns its address; `onProgress` gets 0–100. */
  store: (file: File, onProgress?: (pct: number) => void) => Promise<string>;
  /** The author cancelled the upload: files not yet stored are dropped. */
  cancelled?: () => boolean;
  /** Called after each file, for the progress of the report. */
  onProgress?: (done: number, refused: number) => void;
  /** What happens to one file, for its tile and row: prepared (the size label), the share sent, stored or refused. */
  onFile?: (name: string, ev: FileEvent) => void;
}

/** A step of one file of a batch. */
export type FileEvent =
  | { stage: "prepared"; size: string }
  | { stage: "progress"; pct: number }
  | { stage: "stored" }
  | { stage: "refused" };

/**
 * The size label of a prepared file: «214 КБ», or «3,4 МБ → 1,7 МБ, сжат без потери качества» when a heavy PNG was
 * recompressed (decision 51).
 *
 * @param before - The size of the file chosen.
 * @param after - The size of the prepared file.
 * @returns The label.
 */
export function preparedLabel(before: number, after: number): string {
  return after < before ? `${sizeLabel(before)} → ${sizeLabel(after)}, сжат без потери качества` : sizeLabel(before);
}

/** A file the editor did not take. */
export interface RefusedFile {
  name: string;
  /** Size label: «2,6 МБ». */
  size: string;
  reason: string;
  /** The title of the accepted file before it in the batch; a file chosen instead goes after its scene. */
  after: string | null;
}

/** What a batch gave. */
export interface BatchResult {
  shots: Screenshot[];
  refused: RefusedFile[];
}

/**
 * The title a file gives its scene and image: the name without the extension.
 *
 * @param name - The file name.
 * @returns The title.
 */
export function titleOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/**
 * A size as the report shows it: «2,6 МБ», «840 КБ».
 *
 * @param bytes - The size.
 * @returns The label.
 */
export function sizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} МБ`;
  return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

/**
 * Prepares and stores a batch of files in the natural order of their names.
 *
 * @param files - The files the author dropped or chose.
 * @param deps - Preparing and storing.
 * @returns The stored screenshots and the refused files.
 */
export async function runBatch(files: readonly File[], deps: BatchDeps): Promise<BatchResult> {
  const sorted = files.slice().sort((a, b) => naturalCompare(a.name, b.name));
  const shots: Screenshot[] = [];
  const refused: RefusedFile[] = [];
  let after: string | null = null;
  for (const file of sorted) {
    if (deps.cancelled?.()) break;
    const prepared = await deps.prepare(file);
    if (!prepared.ok) {
      refused.push({ name: file.name, size: sizeLabel(file.size), reason: prepared.reason, after });
      deps.onFile?.(file.name, { stage: "refused" });
    } else {
      deps.onFile?.(file.name, { stage: "prepared", size: preparedLabel(file.size, prepared.file.size) });
      try {
        const address = await deps.store(prepared.file, (pct) => deps.onFile?.(file.name, { stage: "progress", pct }));
        const title = titleOf(file.name);
        shots.push({ title, file: address, w: prepared.width, h: prepared.height });
        after = title;
        deps.onFile?.(file.name, { stage: "stored" });
      } catch {
        refused.push({ name: file.name, size: sizeLabel(file.size), reason: "Не удалось загрузить на сервер", after });
        deps.onFile?.(file.name, { stage: "refused" });
      }
    }
    deps.onProgress?.(shots.length, refused.length);
  }
  return { shots, refused };
}

/**
 * The place in the device's scenes for a file chosen instead of a refused one: after the scene of the
 * accepted file before it, or at the start of the batch's scenes when none was before it.
 *
 * @param sceneTitles - Titles of the device's scenes, in order.
 * @param after - The title of the accepted file before the refused one.
 * @param first - The title of the batch's first scene, when there was no file before.
 * @returns The index to insert at.
 */
export function placeOf(sceneTitles: readonly string[], after: string | null, first: string | null): number {
  if (after !== null) {
    const i = sceneTitles.lastIndexOf(after);
    if (i >= 0) return i + 1;
  }
  if (first !== null) {
    const i = sceneTitles.indexOf(first);
    if (i >= 0) return i;
  }
  return after === null ? 0 : sceneTitles.length;
}
