/**
 * @module features/sim-editor/inspector/font-upload
 * @description The upload of the fonts of «Вид информационной системы» (card 8.9, decisions Э4-10, Э4-23). A file is
 * checked in the browser before it is sent: its format by its first bytes (the rule of the server), its size against
 * the limit of one font and the total of the scenario's fonts. A stored file becomes a font of the scenario named by
 * its file. The report is the one of the gallery: what was loaded, what was refused and why, and «Выбрать другой файл»
 * for a refused one.
 */
import { useCallback, useState } from "react";
import { fontFormatOf, MAX_FONT_BYTES, MAX_FONTS_BYTES, type FontFormat } from "@shared/sim/limits";
import { fontFromFileName, type FontFaceName } from "../document/look";
import { sizeLabel, type RefusedFile } from "../start/batch";
import { storeMedia, type ReportedUpload, type UploadReportState } from "../start/start-view";

/** A font stored in the library: its face and its address. */
export type StoredFont = FontFaceName & { file: string };

/** What the upload needs: storing a file. */
export interface FontUploadDeps {
  store: (file: File) => Promise<string>;
}

/** The refusal of a file over the limit of one font. */
export const FONT_TOO_BIG = "Больше 1 МБ на файл";

/** The refusal of a file that would take the fonts over their total. */
export const FONTS_TOO_BIG = "Больше 4 МБ на все шрифты сценария";

/** The refusal of a file the server did not take. */
export const FONT_NOT_STORED = "Не удалось загрузить на сервер";

/**
 * The refusal of a file that is not a font of the four formats.
 *
 * @param name - The file name.
 * @returns «Формат EOT не поддерживается».
 */
export function formatRefusal(name: string): string {
  const ext = /\.([^.]+)$/.exec(name)?.[1];
  return ext ? `Формат ${ext.toUpperCase()} не поддерживается` : "Формат не поддерживается";
}

/**
 * Checks a font file before it is sent.
 *
 * @param file - The file.
 * @param taken - Bytes the scenario's fonts take already, with the files of the batch before this one.
 * @returns The format, or the reason of the refusal.
 */
export async function checkFont(file: File, taken: number): Promise<{ format: FontFormat } | { reason: string }> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const format = fontFormatOf(head);
  if (!format) return { reason: formatRefusal(file.name) };
  if (file.size > MAX_FONT_BYTES) return { reason: FONT_TOO_BIG };
  if (taken + file.size > MAX_FONTS_BYTES) return { reason: FONTS_TOO_BIG };
  return { format };
}

/**
 * Uploads fonts: checks, stores and names each file; the stored ones become fonts of the scenario as one edit.
 *
 * @param files - The files.
 * @param taken - Bytes the scenario's fonts take already.
 * @param deps - Storing.
 * @returns The stored fonts and the refused files.
 */
export async function uploadFonts(files: readonly File[], taken: number, deps: FontUploadDeps): Promise<{ fonts: StoredFont[]; refused: RefusedFile[] }> {
  const fonts: StoredFont[] = [];
  const refused: RefusedFile[] = [];
  let total = taken;
  for (const file of files) {
    const checked = await checkFont(file, total);
    if ("reason" in checked) {
      refused.push({ name: file.name, size: sizeLabel(file.size), reason: checked.reason, after: null });
      continue;
    }
    try {
      const address = await deps.store(file);
      fonts.push({ ...fontFromFileName(file.name), file: address });
      total += file.size;
    } catch {
      refused.push({ name: file.name, size: sizeLabel(file.size), reason: FONT_NOT_STORED, after: null });
    }
  }
  return { fonts, refused };
}

/**
 * The upload of fonts and its report.
 *
 * @param addFonts - Makes the fonts of the stored files, as one edit.
 * @param taken - Bytes the scenario's fonts take now.
 * @param deps - Storing; the server's by default.
 * @returns The report and the actions.
 */
export function useFontUpload(
  addFonts: (fonts: StoredFont[]) => void,
  taken: number,
  deps: FontUploadDeps = { store: (f) => storeMedia(f) },
): ReportedUpload & { load: (files: File[]) => Promise<void> } {
  const [report, setReport] = useState<UploadReportState | null>(null);

  const load = useCallback(async (files: File[]) => {
    if (!files.length) return;
    setReport({ over: false, total: files.length, done: 0, refusing: 0, scenes: 0, refused: [], first: null, loading: [], folder: null });
    const r = await uploadFonts(files, taken, deps);
    if (r.fonts.length) addFonts(r.fonts);
    setReport({ over: true, total: files.length, done: r.fonts.length, refusing: r.refused.length, scenes: 0, refused: r.refused, first: null, loading: [], folder: null });
  }, [addFonts, taken, deps]);

  const repick = useCallback(async (index: number, file: File) => {
    const r = await uploadFonts([file], taken, deps);
    if (r.fonts.length) {
      addFonts(r.fonts);
      setReport((p) => p && { ...p, done: p.done + 1, refused: p.refused.filter((_, i) => i !== index) });
    } else {
      setReport((p) => p && { ...p, refused: p.refused.map((x, i) => (i === index ? r.refused[0] : x)) });
    }
  }, [addFonts, taken, deps]);

  return { report, load, repick, cancel: () => {}, close: () => setReport(null) };
}
