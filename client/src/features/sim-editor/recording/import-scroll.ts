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
 */
import type { Rect } from "./compare";
import type { ImportModel, ImportSession } from "./import-session";
import { clock, plural, type ImportPlan } from "./plan";
import type { RecSeries } from "./roles";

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
  /** «Кадр 2 · первый кадр серии». */
  firstCaption: string;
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
    return { tone: "warning", icon: "triangle-alert", text: `Разрыв: кадры ${fs[i]} и ${fs[i + 1]} не перекрываются` };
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
      {
        label: "Кадры",
        value: `${frames.join(", ")} · ${seriesStitches(series) ? "все в склейке" : "панорама не собрана"}`,
      },
    ],
    status: seriesStatus(series),
    firstCaption: `Кадр ${series.start} · первый кадр серии`,
  };
}
