/**
 * @module features/sim-editor/media/stitch-series
 * @description The model of the stitching windows (step 10, cards 18.6–18.8) without React: the order of a series —
 * by file names, a frame added later goes where its name puts it, a dragged frame keeps the place it was dropped at —
 * the frames of another size, the name of the panorama, and the words of the window: the meta of a frame, the label of
 * a seam, the line of the result and the banner of the problems (a gap, an ambiguous seam, a spot of one frame).
 */
import type { ScrollAxis } from "@shared/sim/contract";
import { MAX_IMAGE_SIDE } from "@shared/sim/limits";
import { naturalCompare } from "../document/ids";
import { tileSpans } from "../document/scroll-objects";
import type { StitchGap, StitchSpot } from "./stitch";

/** A screenshot of a series. */
export interface SeriesFrame {
  /** Its key in the window; a replaced file gets a new one. */
  key: string;
  /** The file name, or the title of a gallery image. */
  name: string;
  /** The address to read it from: an object address of a file, or the address of a gallery image. */
  src: string;
  w: number;
  h: number;
  /** The address is an object address the window revokes. */
  own?: boolean;
}

/**
 * Puts frames into a series where their names go: before the first frame whose name comes later. A series sorted by
 * names stays sorted; a series the author reordered keeps its order, and the new frame lands next to its namesakes.
 *
 * @param list - The series.
 * @param add - The new frames.
 * @returns The new series.
 */
export function insertByName(list: readonly SeriesFrame[], add: readonly SeriesFrame[]): SeriesFrame[] {
  const out = list.slice();
  for (const f of add.slice().sort((a, b) => naturalCompare(a.name, b.name))) {
    const at = out.findIndex((x) => naturalCompare(x.name, f.name) > 0);
    out.splice(at < 0 ? out.length : at, 0, f);
  }
  return out;
}

/**
 * A frame dragged to another place of the series.
 *
 * @param list - The series.
 * @param from - The index of the frame.
 * @param to - The index it is dropped at.
 * @returns The new series, or the same one for a drop on its own place.
 */
export function moveInSeries<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return list.slice();
  const out = list.slice();
  const [f] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, f);
  return out;
}

/**
 * The size most frames of a series have, and the frames of another size (card 18.6: they are refused with the reason).
 *
 * @param list - The series.
 * @returns The size and the keys of the odd frames.
 */
export function seriesSize(list: readonly SeriesFrame[]): { w: number; h: number; odd: Set<string> } {
  const count = new Map<string, number>();
  for (const f of list) count.set(`${f.w}x${f.h}`, (count.get(`${f.w}x${f.h}`) ?? 0) + 1);
  const top = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "0x0";
  const [w, h] = top.split("x").map(Number);
  return { w, h, odd: new Set(list.filter((f) => f.w !== w || f.h !== h).map((f) => f.key)) };
}

/**
 * The name a panorama gets: the common start of the names of the series without the numbers and the extension —
 * «Справочник 01.png … Справочник 12.png» give «Справочник».
 *
 * @param names - The names of the frames.
 * @param fallback - The name when the frames share nothing.
 * @returns The name.
 */
export function seriesName(names: readonly string[], fallback = "Панорама"): string {
  const bare = names.map((n) => n.replace(/\.[^.]+$/, ""));
  if (!bare.length) return fallback;
  let prefix = bare[0];
  for (const n of bare) while (!n.startsWith(prefix)) prefix = prefix.slice(0, -1);
  const name = prefix.replace(/[\s_\-·.(]*\d*$/u, "").trim();
  return name || fallback;
}

/**
 * The meta of a frame in the list of the stitching window: its size and how it joins the previous one.
 *
 * @param f - The frame.
 * @param before - The seam before it: its shift now (absent while there are no seams — the series is not analysed or
 * nothing was found), whether it is a gap and whether it is ambiguous and not chosen; absent for a frame out of the
 * series.
 * @param first - It is the first frame of the series.
 * @returns The words: «1920 × 1200 · сдвиг 360»; only the size without a seam.
 */
export function frameMeta(f: Pick<SeriesFrame, "w" | "h">, before: { shift: number | undefined; gap: boolean; ambiguous: boolean } | undefined, first: boolean): string {
  const size = `${f.w} × ${f.h}`;
  if (first) return `${size} · первый`;
  if (!before) return `${size} · не в склейке`;
  if (before.gap) return `${size} · не перекрывается с предыдущим`;
  if (before.ambiguous) return `${size} · сдвиг неоднозначен`;
  return before.shift === undefined ? size : `${size} · сдвиг ${before.shift}`;
}

/**
 * The label of a seam on the panorama: the frame whose new rows begin there and its shift, or the gap.
 *
 * @param n - The number of the frame in the list, from 1.
 * @param shift - The shift of the seam.
 * @param gap - The gap before the frame, when there is one.
 * @returns The words: «кадр 7 · сдвиг 360», «кадр 9 · разрыв 288 px».
 */
export function seamLabel(n: number, shift: number, gap?: StitchGap): string {
  return gap ? `кадр ${n} · разрыв${gap.length ? ` ${gap.length} px` : ""}` : `кадр ${n} · сдвиг ${shift}`;
}

/**
 * The line of the result under the panorama.
 *
 * @param w - The width of the panorama.
 * @param h - Its height.
 * @param axis - The axis.
 * @param size - The weight of the PNG, «около 412 КБ», once it is known.
 * @returns The words.
 */
export function resultLine(w: number, h: number, axis: ScrollAxis, size?: string): string {
  const tiles = tileSpans(axis === "y" ? h : w, MAX_IMAGE_SIDE).length;
  return `Панорама ${w} × ${h} · плиток ${tiles}${size ? ` · ${size}` : ""}`;
}

/** The banner of a stitch with problems (card 18.8). */
export interface StitchProblems {
  tone: "error" | "warning";
  title: string;
  description: string;
  /** «Создать элемент» stays unavailable, with this tip. */
  blocked: string | null;
}

/**
 * What is wrong with a stitch: a gap stops it, an ambiguous seam and a spot only warn.
 *
 * @param numbers - The number in the list of every frame of the series, from 1.
 * @param gaps - The gaps of the stitch.
 * @param unresolved - The seams that are ambiguous and not chosen, by index.
 * @param spots - The spots that reach out of an overlap.
 * @returns The banner, or `null` for a clean stitch.
 */
export function stitchProblems(
  numbers: readonly number[], gaps: readonly StitchGap[], unresolved: readonly number[], spots: readonly StitchSpot[],
): StitchProblems | null {
  const pair = (i: number) => `${numbers[i]} и ${numbers[i + 1]}`;
  const notes: string[] = [];
  if (unresolved.length) notes.push(`${unresolved.length > 1 ? "Швы" : "Шов"} ${unresolved.map(pair).join(", ")} ${unresolved.length > 1 ? "неоднозначны" : "неоднозначен"}: выберите сдвиг`);
  for (const s of spots) notes.push(`На кадре ${numbers[s.frame]} пятно ${s.rect.w} × ${s.rect.h} px вне перекрытия — курсор? Переснимите кадр`);
  if (gaps.length) {
    const g = gaps[0];
    const what = g.length ? `${g.length} px списка не сняты` : "часть списка не снята";
    const more = gaps.length > 1 ? `, и ещё разрывов: ${gaps.length - 1}` : "";
    return {
      tone: "error",
      title: `Кадры ${pair(g.after)} не перекрываются: ${what}${more}`,
      description: ["Добавьте скриншот между ними", ...notes].join(". "),
      blocked: `Сначала устраните разрыв между кадрами ${pair(g.after)}`,
    };
  }
  if (!notes.length) return null;
  const [head, ...rest] = notes;
  return { tone: "warning", title: head, description: rest.join(". "), blocked: null };
}
