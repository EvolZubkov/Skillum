/**
 * @module shared/sim/grade-view
 *
 * What the result dialog of a participant's run says about its grade when the test grades the scenario by
 * axes (step П4, П4-12; sim-scenario-task.html, states 3.1–3.4; player-screens.md, section 3). Pure: it
 * turns a graded result into the words and numbers of the dialog, and the player only lays them out —
 * so the wording is tested without a DOM and is the same on both hosts.
 *
 * Two parts, under two rules of showing:
 *
 * - the VERDICT of the threshold — a run that reached the goal but walked too long a path earns nothing,
 *   and the participant is always told why (title «Задание не засчитано»), even when the test shows no
 *   details;
 * - the ROWS of the grade — every axis that takes part with its percent and the reason, then the total.
 *   The route's name and the step counts give the key away just as correct answers do, so the rows and
 *   the step limit are shown under the test's rule of showing results (`showDetails`).
 */
import { formatPercent } from "../text/points";
import type { SimResult } from "./contract";
import { analyzeRun, axesRatio, type OptimumView, type RunAnalysis } from "./analysis";
import type { SimScoringInput } from "./grade";
import { DEFAULT_SIM_PENALTIES, goalShare } from "./scoring";
import type { PlayableScenario } from "./variant";

/** One row of the table «Оценка задания». */
export interface GradeRow {
  label: string;
  /** The percent, e.g. «90%». */
  value: string;
  why: string;
  /** The last row, «Итог». */
  total?: boolean;
}

/** The grade part of the result dialog. */
export interface GradeView {
  /** The goal was reached but the path was longer than the threshold allows: the run earns nothing. */
  belowThreshold: boolean;
  /** Title of the dialog when the run is not counted; `null` — the usual title of the outcome. */
  title: string | null;
  /** The sentence under the title when the run is not counted, with the step limit when details are shown. */
  text: string | null;
  /** Rows of «Оценка задания»; empty when details are hidden. */
  rows: GradeRow[];
}

/**
 * Did the run stop before the end of the task: the participant left early, the time ran out, or the engine aborted it?
 * Such a run has no way to judge — decision 148, the rule of decision 146 for the grade card. Read from the outcome
 * first, because a result read back from the package's cell carries no `goal`.
 */
export function isUnfinishedRun(result: Pick<SimResult, "outcome" | "goal">): boolean {
  return result.outcome === "exited" || result.outcome === "timeout" || result.goal?.end === "abort";
}

/** The value of an axis the run did not earn a judgement on: not a number, not zero. */
const NOT_JUDGED = "\u2014";

/** A share 0-1 as a percent of the attempt: «90%», «66,7%». */
export function percent(share: number): string {
  return formatPercent(share * 100);
}

/** A step count the Russian way: «8,5», «13». */
export function steps(n: number): string {
  return String(Math.round(n * 10) / 10).replace(".", ",");
}

/**
 * A step count with its unit: «9 шагов», «8,5 шага». The unit agrees with the number as it is SHOWN (rounded to 0.1),
 * so a cost that rounds to a whole number takes the whole-number form.
 */
export function stepsWithUnit(n: number): string {
  return `${steps(n)} ${stepWord(Math.round(n * 10) / 10)}`;
}

/** «шаг / шага / шагов» after a count; a fractional count takes «шага». */
export function stepWord(n: number): string {
  return plural(n, "шаг", "шага", "шагов");
}

function plural(n: number, one: string, few: string, many: string): string {
  if (!Number.isInteger(n)) return few;
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

function mmss(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The most a run may cost and still be counted, rounded DOWN to 0.1: `rating × C(r) / threshold`. */
export function stepLimit(rating: number, cost: number, threshold: number): number {
  return Math.floor(((rating * cost) / threshold) * 10 + 1e-9) / 10;
}

/** The things that lowered accuracy, in words: «1 подсказка, 2 неверных значения». */
function accuracyWhy(result: SimResult, scoring: SimScoringInput): string {
  const p = { ...DEFAULT_SIM_PENALTIES, ...(scoring.penalties ?? {}) };
  const c = result.counts;
  const parts: string[] = [];
  const add = (n: number, penalty: number, one: string, few: string, many: string) => {
    if (n > 0 && penalty > 0) parts.push(`${n} ${plural(n, one, few, many)}`);
  };
  add(c.blocked, p.blocked, "недоступное действие", "недоступных действия", "недоступных действий");
  add(c.wrongValues, p.wrongValue, "неверное значение", "неверных значения", "неверных значений");
  add(c.traps, p.trap, "ошибочное действие", "ошибочных действия", "ошибочных действий");
  add(c.hints, p.hint, "подсказка", "подсказки", "подсказок");
  return parts.length ? parts.join(", ") : "ошибок и подсказок нет";
}

/**
 * The grade part of the result dialog of a run graded by axes.
 *
 * @param play The device view played.
 * @param result The graded run (`gradeSimRun`): it carries `axes`.
 * @param scoring The resolved scoring of the question in the test.
 * @param optimum The baked optimum of the device played; absent — searched.
 * @param showDetails The test's rule of showing results.
 * @param known The facts of the run when the caller has them already — step П4в: the card of the results
 *   reads the route and the cost STORED with the run (the package keeps no protocol in its cell), so it does
 *   not replay; absent — the run is analysed here.
 * @returns `null` when the run is not graded by axes — the dialog stays as it was before П4.
 */
export function gradeView(
  play: PlayableScenario,
  result: SimResult,
  scoring: SimScoringInput | null | undefined,
  optimum: OptimumView | null | undefined,
  showDetails: boolean,
  known?: RunAnalysis,
): GradeView | null {
  if (scoring?.model !== "axes" || !result.axes) return null;
  const axes = result.axes;
  const efficiencyOn = scoring.axes?.efficiency !== false;
  const threshold = efficiencyOn ? (scoring.minEfficiency ?? null) : null;
  const analysis = known ?? analyzeRun(play, result, { threshold, optimum: optimum ?? null });
  const reached = goalShare(result, scoring.countPartial ?? true) > 0;
  const belowThreshold = reached && analysis.belowThreshold;

  // The step limit of the way the run is judged by: its route, or the optimum outside the routes.
  const route = analysis.route ? play.routes.find((r) => r.id === analysis.route!.id) : undefined;
  const ownRating = route ? route.rating : (play.settings.otherRouteRating ?? 1);
  const ownCost = route ? analysis.route!.cost : analysis.optimum;
  const limit = threshold !== null && ownCost !== null ? stepLimit(ownRating, ownCost, threshold) : null;

  const lead = result.outcome === "partial" ? "Цель достигнута частично" : "Цель достигнута";
  const text = belowThreshold
    ? showDetails && limit !== null
      ? `${lead}, но путь длиннее допустимого: ${stepsWithUnit(analysis.cost)}, засчитывается не дороже ${stepsWithUnit(limit)}.`
      : `${lead}, но путь длиннее допустимого.`
    : null;
  if (!showDetails) return { belowThreshold, title: belowThreshold ? "Задание не засчитано" : null, text, rows: [] };

  const rows: GradeRow[] = [];
  const resultWhy = belowThreshold
    ? "путь длиннее допустимого"
    : result.outcome === "success"
      ? "цель достигнута"
      : result.outcome === "partial"
        ? axes.result > 0 ? "цель достигнута частично" : "частичное выполнение не засчитывается"
        : "цель не достигнута";
  rows.push({ label: "Результат", value: percent(axes.result), why: resultWhy });

  if (efficiencyOn && isUnfinishedRun(result)) {
    // Decision 148: a run that stopped short has no path to judge; a «100%» for «0 шагов» would read as praise.
    rows.push({ label: "Эффективность пути", value: NOT_JUDGED, why: "не оценивается: задание не доведено до конца" });
  } else if (efficiencyOn && analysis.efficiency !== null) {
    const walked = stepsWithUnit(analysis.cost);
    let why: string;
    if (analysis.route && analysis.route.cost !== null) {
      why = `${walked}; по маршруту «${analysis.route.title}» хватает ${stepsWithUnit(analysis.route.cost)}`;
      if (analysis.route.rating < 1) why += `, оценка маршрута — ${percent(analysis.route.rating)}`;
    } else {
      why = `${walked}; путь не совпал с маршрутами задания, лучший путь — ${stepsWithUnit(analysis.optimum ?? 0)}`;
      if (play.settings.otherRouteRating !== undefined) why += `, оценка пути вне маршрутов — ${percent(play.settings.otherRouteRating)}`;
    }
    if (belowThreshold && threshold !== null) why += `; порог — ${Math.round(threshold * 100)}`;
    rows.push({ label: "Эффективность пути", value: percent(axes.efficiency), why });
  }

  rows.push({ label: "Точность", value: percent(axes.accuracy), why: accuracyWhy(result, scoring) });

  const norm = play.settings.normSeconds;
  if (scoring.axes?.time === true && norm && norm > 0) {
    rows.push({ label: "Время", value: percent(axes.time), why: `${mmss(result.durationMs)} при норме ${mmss(norm * 1000)}` });
  }

  rows.push({ label: "Итог", value: percent(axesRatio(axes)), why: "произведение осей, доля цены задания", total: true });
  return { belowThreshold, title: belowThreshold ? "Задание не засчитано" : null, text, rows };
}
