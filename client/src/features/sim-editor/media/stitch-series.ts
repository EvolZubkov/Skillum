/**
 * @module features/sim-editor/media/stitch-series
 * @description The model of the stitching windows (step 10, cards 18.6–18.8) without React: the order of a series —
 * by file names, a frame added later goes where its name puts it, a dragged frame keeps the place it was dropped at —
 * the frames of another size, the name of the panorama, and the words of the window: the meta of a frame, the label of
 * a seam, the line of the result and the banner of the problems (a gap, an ambiguous seam, a spot of one frame).
 * The stitch then puts the frames in the order their content gives (card 18.15): a frame the author dragged or took out
 * of the stitch keeps its place, the others fill the rest; the words say which files were named out of the order of the
 * scroll and which frames were taken while the list was repainting.
 */
import type { ScrollAxis } from "@shared/sim/contract";
import { MAX_IMAGE_SIDE } from "@shared/sim/limits";
import { naturalCompare } from "../document/ids";
import { tileSpans } from "../document/scroll-objects";
import type { StitchGap, StitchSpot, TornBand } from "./stitch";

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
  /** A frame of a recording (task Р26): its time «0:07», said in the list instead of the size. */
  at?: string;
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
export function frameMeta(
  f: Pick<SeriesFrame, "w" | "h" | "at">,
  before: { shift: number | undefined; gap: boolean; ambiguous: boolean } | undefined,
  first: boolean,
): string {
  const size = f.at ?? `${f.w} × ${f.h}`;
  if (first) return `${size} · первый`;
  if (!before) return `${size} · не в склейке`;
  if (before.gap) return `${size} · не перекрывается с предыдущим`;
  if (before.ambiguous) return `${size} · сдвиг неоднозначен`;
  return before.shift === undefined ? size : `${size} · сдвиг ${before.shift}`;
}

/**
 * The label of a seam on the panorama: the frame whose new rows begin there and its shift, or the gap.
 *
 * @param n - The label of the frame: see {@link frameLabels}.
 * @param shift - The shift of the seam.
 * @param gap - The gap before the frame, when there is one.
 * @returns The words: «кадр 7 · сдвиг 360», «кадр 9 · разрыв 288 px».
 */
export function seamLabel(n: string | number, shift: number, gap?: StitchGap): string {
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

/**
 * The line under a panorama that has a gap (card 18.8): it is not built, whatever its size would be.
 *
 * @param numbers - The labels of the frames of the stitch.
 * @param gaps - The gaps of the stitch.
 * @returns The words, or `null` without a gap.
 */
export function unbuiltLine(numbers: readonly (string | number)[], gaps: readonly StitchGap[]): string | null {
  const g = gaps[0];
  return g ? `Панорама не собрана: разрыв между кадрами ${numbers[g.after]} и ${numbers[g.after + 1]}` : null;
}

/**
 * The seam to select once a series is stitched (card 18.8): the first ambiguous one waits for the author's choice, else
 * the first gap, else the first seam.
 *
 * @param gaps - The gaps of the stitch.
 * @param unresolved - The ambiguous seams without a choice, by index.
 * @returns The index of the seam.
 */
export function problemSeam(gaps: readonly StitchGap[], unresolved: readonly number[]): number {
  return unresolved[0] ?? gaps[0]?.after ?? 0;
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
 * @param numbers - The label of every frame of the series: see {@link frameLabels}.
 * @param gaps - The gaps of the stitch.
 * @param unresolved - The seams that are ambiguous and not chosen, by index.
 * @param spots - The spots that reach out of an overlap.
 * @param recording - The series of a recording (task Р26, card 19.39): no screenshot can be added to it, a gap only
 * warns — the series then makes no scrolling element.
 * @returns The banner, or `null` for a clean stitch.
 */
export function stitchProblems(
  numbers: readonly (string | number)[], gaps: readonly StitchGap[], unresolved: readonly number[], spots: readonly StitchSpot[],
  recording = false,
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
      tone: recording ? "warning" : "error",
      title: `Кадры ${pair(g.after)} не перекрываются: ${what}${more}`,
      description: [recording ? "Панорама не собрана, элемент прокрутки из серии не создаётся"
        : "Добавьте скриншот между ними", ...notes].join(". "),
      blocked: `Сначала устраните разрыв между кадрами ${pair(g.after)}`,
    };
  }
  if (!notes.length) return null;
  const [head, ...rest] = notes;
  return { tone: "warning", title: head, description: rest.join(". "), blocked: null };
}

/**
 * Puts a series in the order the stitch found (card 18.15). The frames to keep — dragged by the author, out of the
 * stitch, or not analysed yet — stay at their places; the others fill the free places in the order found.
 *
 * @param list - The series.
 * @param found - The keys in the order found.
 * @param keep - The keys that keep their places.
 * @returns The new series, or the same one when nothing moves.
 */
export function applyFoundOrder(list: readonly SeriesFrame[], found: readonly string[], keep: ReadonlySet<string>): readonly SeriesFrame[] {
  const known = new Set(found);
  const stays = (f: SeriesFrame) => keep.has(f.key) || !known.has(f.key);
  const byKey = new Map(list.map((f) => [f.key, f]));
  const queue = found.filter((k) => byKey.has(k) && !stays(byKey.get(k)!)).map((k) => byKey.get(k)!);
  const out = list.map((f) => (stays(f) ? f : queue.shift()!));
  return out.every((f, i) => f === list[i]) ? list : out;
}

/** The most frames {@link orderNote} names one by one. */
const NAMED_MOVES = 6;

const bareName = (name: string) => name.replace(/\.[^.]+$/, "");

/** Names joined as in a sentence: «A», «A и B», «A, B и C». */
function joined(names: readonly string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} и ${names[names.length - 1]}`;
}

/**
 * The note over the stitching window (card 18.15): which files were named out of the order the list was shot in, and
 * which frames were taken while it was repainting and stay out of the stitch.
 *
 * @param names - The names of the frames the stitch put in order, as they stand.
 * @param tornOff - The names of the torn frames out of the stitch.
 * @returns The words, or `null` when the order is the order of the names and nothing was torn.
 */
export function orderNote(names: readonly string[], tornOff: readonly string[]): string | null {
  const sorted = names.slice().sort(naturalCompare);
  const blocks: string[][] = [];
  let open = false;
  names.forEach((n, i) => {
    if (n === sorted[i]) { open = false; return; }
    if (!open) blocks.push([]);
    open = true;
    blocks[blocks.length - 1].push(n);
  });
  const notes: string[] = [];
  const moved = blocks.reduce((n, b) => n + b.length, 0);
  if (moved > NAMED_MOVES) {
    // The wheel went back and forth: a list of names would be longer than the window.
    const word = moved % 10 === 1 && moved % 100 !== 11 ? "кадра" : "кадров";
    notes.push(`Кадры расставлены по содержимому: порядок имён файлов не совпал с прокруткой у ${moved} ${word} из ${names.length}`);
  } else if (blocks.length) {
    notes.push(`Кадры расставлены по содержимому: ${blocks.map((b) => joined(b.sort(naturalCompare).map(bareName))).join(", ")} названы не в том порядке, в каком снимался список`);
  }
  if (tornOff.length) {
    const list = joined(tornOff.slice().sort(naturalCompare).map(bareName));
    notes.push(tornOff.length > 1 ? `Кадры ${list} сняты посреди перерисовки — в склейку не взяты` : `Кадр ${list} снят посреди перерисовки — в склейку не взят`);
  }
  return notes.length ? notes.join(". ") : null;
}

/**
 * The words about a torn frame (card 18.15): the parts of it that moved by different shifts, from the reference frame.
 *
 * @param bands - The bands of the frame across the axis, in order.
 * @param ref - The name of the frame the shifts are measured from.
 * @param axis - The axis of the series: the parts lie left to right of a vertical one, top to bottom of a horizontal one.
 * @returns The words.
 */
export function tornNote(bands: readonly TornBand[], ref: string | undefined, axis: ScrollAxis): string {
  const why = "система перерисовывала список, пока снимался кадр, и в панораме строки разошлись бы";
  const parts: number[] = [];
  for (const b of bands) if (parts[parts.length - 1] !== Math.abs(b.shift)) parts.push(Math.abs(b.shift));
  if (parts.length < 2 || !ref) return `Части кадра сдвинуты по-разному: ${why}`;
  const [first, last] = axis === "y" ? ["слева", "справа"] : ["сверху", "снизу"];
  const words = parts.map((d, i) => `${i === 0 ? first : i === parts.length - 1 ? last : "посередине"} — на ${d} px${i === 0 ? ` от кадра ${bareName(ref)}` : ""}`);
  return `Части кадра сдвинуты по-разному: ${words.join(", ")}. ${why[0].toUpperCase()}${why.slice(1)}`;
}

/**
 * The labels of the frames in the seams and the messages of the stitching window (cards 18.7, 18.15). Files named by a
 * number — the recorder's «0040.png» — are called by it as written; a number at the end of a name — «Справочник 07.png»
 * — by its value; when a file has no number, or two files share one, by the place in the list from 1.
 *
 * @param names - The names of the frames, as they stand in the list.
 * @returns The labels, one for every name.
 */
export function frameLabels(names: readonly string[]): string[] {
  const own = names.map((n) => {
    const name = bareName(n).trim();
    if (/^\d+$/.test(name)) return name;
    const m = /(\d+)$/.exec(name);
    return m ? String(Number(m[1])) : null;
  });
  const ok = own.every((x) => x !== null) && new Set(own).size === own.length;
  return ok ? (own as string[]) : names.map((_, i) => String(i + 1));
}
