/**
 * @module shared/sim/run-card
 *
 * One card of the results sub-block «Практические задания» (step П4в, П4в-4 and П4в-6;
 * sim-scenario-learner.html, state 4.4). Pure: it turns the stored answer of a scenario question into the
 * words and numbers of the card, and the template only lays them out — so the web, the package and the
 * report print one card from one rule.
 *
 * What the card says depends on how the test judged the run:
 *
 * - by AXES — the route, every axis with its reason and the total (the rows of {@link gradeView}, which used
 *   to fill the player's own result window);
 * - by PENALTIES — the share of the goal, the penalties and the total;
 * - NOT judged (the scenario has no goal, or the test uses it as a simulation, step П4б) — the tag «Без
 *   оценки», the finale, the time and the errors and hints, without a bar and without axes.
 *
 * The details are shown whenever the sub-block is shown (П4в-6): the card IS the details, and whether the
 * participant sees it is the setting of the results screen, not `showCorrectAnswers`.
 */
import { fallsBelow } from "../numeric/tolerance";
import type { SimResult } from "./contract";
import { efficiency, optimumOfView, viewOfOptimum, type OptimumView, type RunAnalysis } from "./analysis";
import { restoreCompactRun, type SimCompactFacts } from "./compact";
import { judgesRun, simulationScore, type BakedOptimum, type SimScoringInput } from "./grade";
import { gradeView, percent } from "./grade-view";
import { isJudgedResult, scenarioHasGoal } from "./goal";
import { DEFAULT_SIM_PENALTIES, goalShare, isGradedRun, penaltyShare, simulationRatio } from "./scoring";
import type { ScenarioInput } from "./upgrade";
import { playable, type PlayableScenario } from "./variant";

/** One row of a card: «Точность — 90 %, 1 неверное значение». */
export interface SimRunRow {
  label: string;
  value: string;
  /** The reason under the label; absent — none. */
  note?: string;
  /** The last row, «Итог». */
  total?: boolean;
}

/** One card of the sub-block, as the layout receives it (`result.simulations[]`). */
export interface SimRunCard {
  /** The name of the task: the scenario's title. */
  title: string;
  /** The outcome as a tag: «Цель достигнута», «Задание не засчитано», «Без оценки». */
  statusLabel: string;
  /** The tone class of the tag and the bar: `is-pass`, `is-partial`, `is-fail` or `tb-tone--neutral`. */
  passClass: string;
  /** The run was judged: the card has a bar and a total. */
  graded: boolean;
  /** The share of the price earned, 0–100; present only on a judged card. */
  percent?: number;
  rows: SimRunRow[];
}

/** What the host knows about one delivered scenario question. */
export interface SimRunCardInput {
  /** The scenario of the question, or the device view baked into the package. */
  scenario: ScenarioInput | PlayableScenario | null | undefined;
  /** The stored answer: the graded run, or nothing when the question was not answered. */
  answer: unknown;
  /** The resolved scoring of the question in the test; `null` — the system defaults (penalties). */
  scoring?: SimScoringInput | null;
  /** The baked optimum of the content; absent — searched. */
  optimum?: BakedOptimum | null;
  /** The name to print when the scenario cannot be read: the question's prompt. */
  fallbackTitle?: string;
}

/** Titles of the outcomes of a judged run — the words the player's own window used to print. */
const OUTCOME_LABELS: Record<string, string> = {
  success: "Цель достигнута",
  partial: "Цель достигнута частично",
  fail: "Цель не достигнута",
  exited: "Задание прервано",
  timeout: "Время вышло",
  finale: "Задание завершено",
  declared: "Задание завершено",
};

const NOT_COUNTED = "Задание не засчитано";
const UNGRADED = "Без оценки";
const NOT_DONE = "Не выполнено";

function mmss(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** «2 ошибки, 1 подсказка» — what a participant did wrong and asked for, in words. */
function errorsAndHints(result: SimResult): string {
  const c = result.counts;
  const errors = (c.blocked ?? 0) + (c.wrongValues ?? 0) + (c.traps ?? 0);
  const parts: string[] = [];
  if (errors > 0) parts.push(`${errors} ${plural(errors, "ошибка", "ошибки", "ошибок")}`);
  if ((c.hints ?? 0) > 0) parts.push(`${c.hints} ${plural(c.hints, "подсказка", "подсказки", "подсказок")}`);
  return parts.length ? parts.join(", ") : "нет";
}

/** The penalties of a run in words, every kind that cost something. */
function penaltiesWhy(result: SimResult, scoring: SimScoringInput | null | undefined): string {
  const p = { ...DEFAULT_SIM_PENALTIES, ...(scoring?.penalties ?? {}) };
  const c = result.counts;
  const parts: string[] = [];
  const add = (n: number | undefined, penalty: number, one: string, few: string, many: string) => {
    if (n && n > 0 && penalty > 0) parts.push(`${n} ${plural(n, one, few, many)}`);
  };
  add(c.misses, p.miss, "промах", "промаха", "промахов");
  add(c.blocked, p.blocked, "недоступное действие", "недоступных действия", "недоступных действий");
  add(c.wrongValues, p.wrongValue, "неверное значение", "неверных значения", "неверных значений");
  add(c.detours, p.detour, "лишний шаг", "лишних шага", "лишних шагов");
  add(c.traps, p.trap, "ошибочное действие", "ошибочных действия", "ошибочных действий");
  add(c.hints, p.hint, "подсказка", "подсказки", "подсказок");
  return parts.length ? parts.join(", ") : "штрафов нет";
}

/**
 * The facts of a run as they were STORED with it — the route, the cost and the optimum recognised when it
 * was graded (`gradeSimRun`), never a replay: the package keeps no protocol in its cell, and the card must
 * say the same on both hosts.
 */
function storedAnalysis(
  play: PlayableScenario,
  run: SimResult,
  scoring: SimScoringInput | null,
  optimum: OptimumView | null,
): RunAnalysis {
  const view = optimum ?? viewOfOptimum(optimumOfView(play));
  const best = typeof run.optimum === "number" ? run.optimum : view.best;
  const declared = run.route ? play.routes.find((r) => r.id === run.route!.id) : undefined;
  const route = run.route
    ? { id: run.route.id, title: run.route.title, rating: declared?.rating ?? 1, cost: view.routes[run.route.id] ?? null }
    : null;
  const cost = typeof run.cost === "number" ? run.cost : 0;
  const judged = efficiency(cost, best, route, play.settings.otherRouteRating);
  const threshold = scoring?.axes?.efficiency === false ? null : (scoring?.minEfficiency ?? null);
  return {
    cost,
    optimum: best,
    route,
    efficiency: judged,
    lostness: null,
    belowThreshold: judged !== null && typeof threshold === "number" && fallsBelow(judged, threshold),
  };
}

function readPlay(scenario: SimRunCardInput["scenario"], device: string | undefined): PlayableScenario | null {
  if (!scenario) return null;
  try {
    return playable(scenario, device);
  } catch {
    return null;
  }
}

/**
 * The card of one delivered scenario question.
 *
 * @param input What the host knows about the question and its answer.
 * @returns The card; never `null` — a delivered task is always listed, an unanswered one as «Не выполнено».
 */
export function simRunCard(input: SimRunCardInput): SimRunCard {
  // A run read back from the package's cell carries its facts as positions (step П4в, П4в-7): the names
  // are put back from the same scenario first.
  const answer = isGradedRun(input.answer)
    ? (restoreCompactRun(input.scenario, input.answer as SimResult & { facts?: SimCompactFacts }) as SimResult)
    : null;
  const play = readPlay(input.scenario, answer?.device);
  const title = play?.meta.title || answer?.scenario?.title || input.fallbackTitle || "";
  const scoring = input.scoring ?? null;
  const graded = play ? judgesRun(play, scoring) : answer ? isJudgedResult(answer) : true;

  if (!answer) {
    return { title, statusLabel: NOT_DONE, passClass: graded ? "is-fail" : "tb-tone--neutral", graded: false, rows: [] };
  }
  const judged = graded && isJudgedResult(answer) && (play ? scenarioHasGoal(play) : true);
  if (!judged) {
    const finale = answer.finale?.title || OUTCOME_LABELS[answer.outcome] || "";
    const rows: SimRunRow[] = [];
    if (finale) rows.push({ label: "Финал", value: finale });
    rows.push({ label: "Время", value: mmss(answer.durationMs) });
    rows.push({ label: "Ошибки и подсказки", value: errorsAndHints(answer) });
    return { title, statusLabel: UNGRADED, passClass: "tb-tone--neutral", graded: false, rows };
  }

  const share = simulationScore(answer, scoring);
  const rows: SimRunRow[] = [];
  if (answer.route?.title) rows.push({ label: "Маршрут", value: answer.route.title });
  const optimum: OptimumView | null = play ? (input.optimum?.[play.deviceId] ?? null) : null;
  const grade = play ? gradeView(play, answer, scoring, optimum, true, storedAnalysis(play, answer, scoring, optimum)) : null;
  let notCounted = false;
  if (grade) {
    notCounted = grade.belowThreshold;
    for (const row of grade.rows) rows.push({ label: row.label, value: row.value, note: row.why, ...(row.total ? { total: true } : {}) });
  } else {
    const goal = goalShare(answer, scoring?.countPartial ?? true);
    const penalties = { ...DEFAULT_SIM_PENALTIES, ...(scoring?.penalties ?? {}) };
    rows.push({ label: "Доля цели", value: percent(goal) });
    rows.push({ label: "Штрафы", value: `\u2212${percent(goal > 0 ? penaltyShare(answer, penalties) : 0)}`, note: penaltiesWhy(answer, scoring) });
    rows.push({
      label: "Итог",
      value: percent(simulationRatio(answer, penalties, scoring?.countPartial ?? true)),
      note: "доля цели за вычетом штрафов, доля цены задания",
      total: true,
    });
  }
  const statusLabel = notCounted ? NOT_COUNTED : (OUTCOME_LABELS[answer.outcome] ?? "");
  const passClass = notCounted
    ? "is-fail"
    : answer.outcome === "success"
      ? "is-pass"
      : answer.outcome === "partial"
        ? "is-partial"
        : "is-fail";
  return { title, statusLabel, passClass, graded: true, percent: Math.round(share * 100), rows };
}
