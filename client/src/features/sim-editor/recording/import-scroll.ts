/**
 * @module features/sim-editor/recording/import-scroll
 * @description A wheel series in the import window, plan of the recording import, stage И4, task Р25 (card 19.38):
 * what the row of a series shows. Pure: the window draws it.
 *
 * - **The scrolled area** is one for every frame of the series and stands on its first frame: the area the author
 *   set (`ImportSession.areas`, by the frame the series starts on) or the one the analysis found. A new area goes to
 *   the analysis again (`reanalyse`), which searches the seams inside it with the stitching core of step 10.
 * - **The state of the stitch** under the panorama: «Швов 2, разрывов нет», a gap — the first pair that does not overlap,
 *   or nothing moving inside the area the author set. Both of the last make no panorama: the line of the summary says
 *   so, and the series makes no scrolling element.
 * - **The properties**: the head «Запись › Элемент», the role with the frames it is on, the field «Прокручиваемая
 *   область» with where the found one came from, «Серия прокрутки» — the wheel, the scene, the frames.
 * - **The panorama in the scenario** (task Р27): its length, the tiles it is cut into within the image limits, their
 *   keys in the upload of the import beside the frames, and where each frame of the stitch stands in it — the start of
 *   the element and the zones of the clicks inside the area are measured by it.
 */
import { MAX_IMAGE_SIDE } from "@shared/sim/limits";
import { tileSpans } from "../document/scroll-objects";
import type { Rect } from "./compare";
import type { ImportModel, ImportSession } from "./import-session";
import { clock, plural, type ImportPlan } from "./plan";
import type { StitchEdits } from "../media/stitch-dialog";
import type { SeriesFrame } from "../media/stitch-series";
import type { RecSeries, SeriesEdit } from "./roles";
import type { RecFrame } from "./schema";

/** The state of the stitch of a series, under its panorama. */
export interface SeriesStatus {
  tone: "success" | "warning";
  icon: "circle-check" | "triangle-alert";
  text: string;
}

/** What the row of a wheel series shows (card 19.38). */
export interface SeriesView {
  series: RecSeries;
  /** The frames of the series, the start first. */
  frames: number[];
  /** The scrolled area now: the author's or the found one. */
  rect: Rect;
  /** The area the analysis found. */
  found: Rect;
  /** The author set the area: «Вернуть найденную область» is offered. */
  fitted: boolean;
  /** «Найдена по серии: часть кадра, которая сдвигалась между кадрами 2–4». */
  foundText: string;
  /** «Серия колеса · кадры 2, 3, 4 · 0:04–0:08». */
  meta: string;
  /** «У кадров 3 и 4; кадр 2 — сцена, с него серия начинается». */
  roleDesc: string;
  /** «Серия прокрутки»: the wheel, the scene, the frames. */
  lines: { label: string; value: string }[];
  status: SeriesStatus;
  /** «Кадр 2 · первый кадр серии»: the first frame of the panorama. */
  firstCaption: string;
  /** The first frame of the panorama: the area stands on it. */
  first: number;
  /** «3 кадра серии колеса · main.skrec · элемент «Элемент 001»», the subtitle of the stitching window (card 19.39). */
  subtitle: (file: string, name: string) => string;
}

/** The line over the frame of a series (card 19.38). */
export const AREA_HINT = "тяните — сдвинуть · маркеры — размер · стрелки — 1 px, Shift — 10 px";

/** Why the area is one (card 19.38). */
export const AREA_NOTE = "Одна для всех кадров серии; склейка пересчитывается по новой области";

/**
 * The wheel series a stable key names.
 *
 * @param m - The model.
 * @param key - The stable key: `series:N`.
 * @returns The series, or null.
 */
export function seriesOfKey(m: ImportModel, key: string): RecSeries | null {
  return key.startsWith("series:") ? m.analysis.roles.series[Number(key.slice(7))] ?? null : null;
}

/** «кадры 2–4», the frames of a series by its first and last. */
const span = (fs: readonly number[]) => (fs.length > 1 ? `${fs[0]}–${fs[fs.length - 1]}` : String(fs[0]));

/** «3 и 4», «3, 4 и 5». */
function andList(xs: readonly number[]): string {
  return xs.length > 1 ? `${xs.slice(0, -1).join(", ")} и ${xs[xs.length - 1]}` : String(xs[0] ?? "");
}

/**
 * The state of the stitch of a series.
 *
 * @param s - The series.
 * @returns The state.
 */
export function seriesStatus(s: RecSeries): SeriesStatus {
  const fs = [s.start, ...s.frames];
  if (s.still) {
    return { tone: "warning", icon: "triangle-alert", text: `Серия кадров ${span(fs)}: в этой области сдвига нет` };
  }
  const i = s.seams.findIndex((x) => x.gap);
  if (i >= 0) {
    const st = s.stitch;
    return { tone: "warning", icon: "triangle-alert", text: `Разрыв: кадры ${st[i]} и ${st[i + 1]} не перекрываются` };
  }
  return { tone: "success", icon: "circle-check", text: `Швов ${s.seams.length}, разрывов нет` };
}

/**
 * Whether a series makes a panorama: no gap and something moving inside its area.
 *
 * @param s - The series.
 * @returns True when it does.
 */
export const seriesStitches = (s: RecSeries) => !s.gap && !s.still;

/**
 * The lines of the summary about the series that make no panorama (card 19.38): «Серия кадров 2–4: разрыв, панорама не
 * собрана».
 *
 * @param m - The model.
 * @returns The lines, in the order of the series.
 */
export function seriesProblems(m: ImportModel): string[] {
  return m.analysis.roles.series.flatMap((s) => {
    if (seriesStitches(s)) return [];
    const why = s.still ? "в этой области сдвига нет" : "разрыв";
    return [`Серия кадров ${span([s.start, ...s.frames])}: ${why}, панорама не собрана`];
  });
}

/**
 * What the row of a wheel series shows.
 *
 * @param m - The model.
 * @param s - The session: the areas the author set.
 * @param plan - The plan: the name of the scene of the series.
 * @param key - The stable key of the row.
 * @returns The view, or null for a row of no series.
 */
export function seriesView(
  m: ImportModel,
  s: Pick<ImportSession, "areas">,
  plan: ImportPlan,
  key: string,
): SeriesView | null {
  const series = seriesOfKey(m, key);
  if (!series) return null;
  const { rec, passage, roles } = m.analysis;
  const frames = [series.start, ...series.frames];
  const time = (id: number) => rec.frames.find((f) => f.id === id)?.t ?? 0;
  const times = frames.map(time);
  const when = (a: number, b: number) => (clock(a) === clock(b) ? clock(a) : `${clock(a)}–${clock(b)}`);
  // The wheel of the series: its turns from the visit of the start to the last frame of the series.
  const from = passage.visits.find((v) => v.frame === series.start && v.first);
  const to = passage.visits.find((v) => v.frame === frames[frames.length - 1] && v.first);
  const wheel = from && to
    ? passage.visits.slice(from.index, to.index).flatMap((v) => v.events).map((i) => rec.events[i])
      .filter((e) => e.type === "wheel")
    : [];
  const ref = roles.visitScene[from?.index ?? -1] ?? null;
  const scene = ref ? `Кадр ${series.start} «${plan.sceneName(ref)}»` : `Кадр ${series.start}`;
  const fitted = s.areas.has(series.start);
  return {
    series,
    frames,
    rect: { ...series.area },
    found: { ...series.found },
    fitted,
    foundText: `Найдена по серии: часть кадра, которая сдвигалась между кадрами ${span(frames)}`,
    meta: `Серия колеса · кадры ${frames.join(", ")} · ${when(times[0], times[times.length - 1])}`,
    roleDesc: `У ${series.frames.length > 1 ? "кадров" : "кадра"} ${andList(series.frames)}; кадр ${series.start} — `
      + "сцена, с него серия начинается",
    lines: [
      ...(wheel.length ? [{
        label: "Колесо",
        value: `${wheel.length} ${plural(wheel.length, ["деление", "деления", "делений"])}, `
          + when(wheel[0].t, wheel[wheel.length - 1].t),
      }] : []),
      { label: "Сцена", value: scene },
      { label: "Кадры", value: `${frames.join(", ")} · ${framesNote(series)}` },
    ],
    status: seriesStatus(series),
    firstCaption: `Кадр ${series.stitch[0]} · первый кадр серии`,
    first: series.stitch[0],
    subtitle: (file, name) => `${frames.length} ${plural(frames.length, ["кадр", "кадра", "кадров"])} серии колеса · `
      + `${file} · элемент «${name}»`,
  };
}

/**
 * What stands after the frames in «Серия прокрутки» (cards 19.38, 19.39): «все в склейке», «в склейке 2, 4» when the
 * author took some out or put them in another order, «панорама не собрана».
 *
 * @param s - The series.
 * @returns The words.
 */
function framesNote(s: RecSeries): string {
  if (!seriesStitches(s)) return "панорама не собрана";
  const all = [s.start, ...s.frames];
  return s.stitch.join(",") === all.join(",") ? "все в склейке" : `в склейке ${s.stitch.join(", ")}`;
}

/** What the stitching window opens with for a series (card 19.39), without its subtitle and its handler. */
export type SeriesSeed = StitchEdits & { frames: SeriesFrame[] };

/**
 * The stitching window of step 10 opened at a wheel series (task Р26, card 19.39): its frames in the order of the
 * author, those out of the stitch unchecked, the shifts set by hand and the scrolled area of the import window.
 *
 * @param series - The series.
 * @param edit - The edit of the stitching window the session keeps, absent before the first «Готово».
 * @param frames - The frames of the recording.
 * @param url - The address of a frame image; a frame not read yet makes no seed.
 * @returns The seed, or null while a frame image is still being read.
 */
export function seriesSeed(
  series: RecSeries, edit: SeriesEdit | undefined, frames: readonly RecFrame[], url: (id: number) => string | undefined,
): SeriesSeed | null {
  const order = edit ? edit.order : [series.start, ...series.frames];
  // Every image is asked for at once: the reader fetches them side by side.
  const srcs = order.map(url);
  const out: SeriesFrame[] = [];
  for (const [i, id] of order.entries()) {
    const f = frames.find((x) => x.id === id);
    const src = srcs[i];
    if (!f || !src) return null;
    out.push({ key: String(id), name: `Кадр ${id}`, src, w: f.size.w, h: f.size.h, at: clock(f.t) });
  }
  return {
    frames: out,
    order: order.map(String),
    off: (edit?.off ?? []).map(String),
    manual: { ...edit?.manual },
    pinned: (edit?.pinned ?? []).map(String),
    area: series.area,
  };
}

/**
 * The edits «Готово» of the stitching window hands back, as the session keeps them (task Р26): no edit when the
 * series stays as the recording made it, no area when it is the one the analysis found.
 *
 * @param e - The edits of the window.
 * @param series - The series.
 * @returns The edit of the series and its scrolled area.
 */
export function seriesEditOf(e: StitchEdits, series: RecSeries): { edit: SeriesEdit | null; rect: Rect | null } {
  const order = e.order.map(Number);
  const off = e.off.map(Number);
  const plain = order.join(",") === [series.start, ...series.frames].join(",") && !off.length
    && !Object.keys(e.manual).length;
  const f = series.found;
  const a = e.area;
  const found = !a || (a.x === f.x && a.y === f.y && a.w === f.w && a.h === f.h);
  return {
    edit: plain ? null : { order, off, manual: { ...e.manual }, pinned: e.pinned.map(Number) },
    rect: found ? null : a,
  };
}

/**
 * The length of the panorama of a series along its axis (task Р27): the area and every shift after it.
 *
 * @param s - The series.
 * @returns Pixels.
 */
export function panoramaLength(s: Pick<RecSeries, "axis" | "area" | "seams">): number {
  return (s.axis === "y" ? s.area.h : s.area.w) + s.seams.reduce((sum, x) => sum + x.shift, 0);
}

/**
 * The tiles the panorama of a series is cut into (task Р27): as a pasted long image is, within the image limits.
 *
 * @param s - The series.
 * @returns The start and the length of each tile along the axis.
 */
export function seriesTiles(s: Pick<RecSeries, "axis" | "area" | "seams">): { from: number; length: number }[] {
  return tileSpans(panoramaLength(s), MAX_IMAGE_SIDE);
}

/**
 * The rectangle of a tile in the panorama.
 *
 * @param s - The series.
 * @param span - The tile.
 * @returns The rectangle, panorama pixels.
 */
export function tileRect(s: Pick<RecSeries, "axis" | "area">, span: { from: number; length: number }): Rect {
  return s.axis === "y" ? { x: 0, y: span.from, w: s.area.w, h: span.length }
    : { x: span.from, y: 0, w: span.length, h: s.area.h };
}

/** The tiles of a series in an upload stand under keys no frame has: below zero (task Р27). */
const TILES_PER_SERIES = 1000;

/**
 * The key of a tile in the upload of an import.
 *
 * @param series - The index of the series.
 * @param tile - The tile, from 0.
 * @returns A negative key.
 */
export const tileKey = (series: number, tile: number): number => -(series * TILES_PER_SERIES + tile + 1);

/**
 * The tile a key of the upload names.
 *
 * @param key - The key.
 * @returns The series and the tile, or null for a frame.
 */
export function tileOf(key: number): { series: number; tile: number } | null {
  if (key >= 0) return null;
  const n = -key - 1;
  return { series: Math.floor(n / TILES_PER_SERIES), tile: n % TILES_PER_SERIES };
}

/**
 * What the tiles of a series depend on (task Р27): tiles stored by an attempt before with another one are cut again.
 *
 * @param s - The series.
 * @returns A string.
 */
export const seriesSignature = (s: RecSeries): string =>
  JSON.stringify([s.stitch, s.area, s.axis, s.seams.map((x) => x.shift)]);

/**
 * Where a frame of a series stands in its panorama along the axis (task Р27): the shifts before it in the stitch.
 *
 * @param s - The series.
 * @param frame - The frame.
 * @returns Pixels, or null for a frame out of the stitch.
 */
export function offsetOf(s: Pick<RecSeries, "stitch" | "seams">, frame: number): number | null {
  const i = s.stitch.indexOf(frame);
  return i < 0 ? null : s.seams.slice(0, i).reduce((sum, x) => sum + x.shift, 0);
}
