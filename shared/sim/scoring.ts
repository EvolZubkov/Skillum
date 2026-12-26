/**
 * @module shared/sim/scoring
 *
 * How a «Сценарий в ИС» run turns into the share of the question's price
 * (docs/specs/sim-scenario/plan-tests.md, section 2, «Оценка»):
 *
 *   ratio = max(0, goal share − Σ count × penalty)
 *
 * The goal share is 1 for `success`, the weight share of the passed checks for `partial`, and 0
 * for every other outcome (`fail`, `exited`, `timeout`). Penalties are SHARES OF THE PRICE per
 * occurrence, not points: the same scenario then costs the same in a test priced at 1 and in
 * one priced at 10.
 *
 * The values here are the system defaults. The chain «система → тест → вопрос» is
 * {@link resolveSimScoring}: each penalty, and the partial-credit switch, is taken from the
 * nearest level that sets it (stage Э5а).
 *
 * Pure and framework-free: the web grader runs it now, the SCORM runtime gets its twin at Э4.
 */
import type { SimCheckOverrides } from "./goal";

/** Penalty per occurrence, as a share of the question's price. */
export interface SimPenalties {
  /** A click past every zone. */
  miss: number;
  /** An action the system refused (`otherwise`). */
  blocked: number;
  /** A committed field value that failed its check. */
  wrongValue: number;
  /** A harmless extra action («в сторону»). */
  detour: number;
  /** A trap fallen into. */
  trap: number;
  /** A hint shown. */
  hint: number;
}

/** System default penalties. */
export const DEFAULT_SIM_PENALTIES: Readonly<SimPenalties> = Object.freeze({
  miss: 0.02,
  blocked: 0.02,
  wrongValue: 0.05,
  detour: 0.01,
  trap: 0.15,
  hint: 0.05,
});

/** The part of a run result grading reads; the full `SimResult` fits it. */
export interface GradedRun {
  outcome: string;
  goal?: { share?: number } | null;
  counts?: Partial<Record<keyof SimPenalties | "traps" | "misses" | "wrongValues" | "detours" | "hints" | "actions", number>>;
}

/** Is this value a run result at all? An unanswered question has none. */
export function isGradedRun(value: unknown): value is GradedRun {
  return typeof value === "object" && value !== null && typeof (value as { outcome?: unknown }).outcome === "string";
}

/** Share of the goal reached: 1, the partial share, or 0. */
export function goalShare(run: GradedRun, countPartial = true): number {
  if (run.outcome === "success") return 1;
  if (run.outcome === "partial" && countPartial) {
    const share = run.goal?.share;
    return typeof share === "number" && share > 0 ? Math.min(1, share) : 0;
  }
  return 0;
}

/** Total penalty of a run, as a share of the price. */
export function penaltyShare(run: GradedRun, penalties: SimPenalties = DEFAULT_SIM_PENALTIES): number {
  const c = run.counts ?? {};
  const n = (v: unknown) => (typeof v === "number" && v > 0 ? v : 0);
  return (
    n(c.misses) * penalties.miss
    + n(c.blocked) * penalties.blocked
    + n(c.wrongValues) * penalties.wrongValue
    + n(c.detours) * penalties.detour
    + n(c.traps) * penalties.trap
    + n(c.hints) * penalties.hint
  );
}

/**
 * The share of the price a run earns: the goal share minus the penalties, never below zero.
 *
 * @param run The player's result, or anything else for an unanswered question (scores 0).
 */
export function simulationRatio(
  run: unknown,
  penalties: SimPenalties = DEFAULT_SIM_PENALTIES,
  countPartial = true,
): number {
  if (!isGradedRun(run)) return 0;
  const share = goalShare(run, countPartial);
  if (share === 0) return 0;
  return Math.max(0, Math.min(1, share - penaltyShare(run, penalties)));
}

/** The six penalties, in the order the editor shows them. */
export const SIM_PENALTY_KEYS: readonly (keyof SimPenalties)[] = ["miss", "blocked", "wrongValue", "detour", "trap", "hint"];

/** The two ways a scenario run is graded (v2-design.md, 4.2). */
export type SimScoringModel = "penalties" | "axes";

/** The axes a test may switch off; the result and accuracy axes always take part. */
export interface SimAxesSwitches {
  efficiency: boolean;
  time: boolean;
}

/** One level of the chain: every field may be absent — then the level above decides. */
export interface SimScoringLevel {
  model?: SimScoringModel | null;
  penalties?: Partial<SimPenalties> | null;
  countPartial?: boolean | null;
  axes?: Partial<SimAxesSwitches> | null;
  /** Share in (0; 1]; `null` — «no threshold» (on a question it lifts the scenario's and the test's). */
  minEfficiency?: number | null;
  /**
   * Step П4б (П4б-1): does the test grade the run. `false` — the scenario is used as a simulation:
   * its run takes no part in the score and the verdict.
   */
  graded?: boolean | null;
  /** Step П4б (П4б-8): overrides of the goal checks — the question-in-test level only. */
  checks?: SimCheckOverrides | null;
}

/** What the scenario itself sets for grading: its threshold (decision 118). */
export interface SimScenarioLevel {
  minEfficiency?: number | null;
}

/** The fully resolved scoring of one scenario question in one test. */
export interface ResolvedSimScoring {
  kind: "simulation";
  model: SimScoringModel;
  penalties: SimPenalties;
  countPartial: boolean;
  axes: SimAxesSwitches;
  /** The efficiency threshold; `null` — none. */
  minEfficiency: number | null;
  /**
   * Step П4б: does the test grade the run — «вопрос в тесте → тест → система», the system says yes.
   * A run is judged when this holds AND the scenario has a goal (П4б-2).
   */
  graded: boolean;
  /** Step П4б: the question's overrides of the goal checks, only the valid entries; absent — none. */
  checks?: SimCheckOverrides;
}

/** The system defaults of the axes: path efficiency on, time off. */
export const DEFAULT_SIM_AXES: Readonly<SimAxesSwitches> = Object.freeze({ efficiency: true, time: false });

/** A penalty a level may legitimately set: a finite share of the price in [0, 1]. */
function isShare(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

/** A threshold a level may legitimately set: a finite share in (0, 1]. */
function isThreshold(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 1;
}

function isModel(value: unknown): value is SimScoringModel {
  return value === "penalties" || value === "axes";
}

/**
 * The overrides of goal checks a level may legitimately set: a positive finite weight, a boolean
 * criticality; an entry with neither is dropped.
 */
function validChecks(value: unknown): SimCheckOverrides | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const out: SimCheckOverrides = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry !== "object" || entry === null) continue;
    const { weight, critical } = entry as { weight?: unknown; critical?: unknown };
    const one: { weight?: number; critical?: boolean } = {};
    if (typeof weight === "number" && Number.isFinite(weight) && weight > 0) one.weight = weight;
    if (typeof critical === "boolean") one.critical = critical;
    if (one.weight !== undefined || one.critical !== undefined) out[key] = one;
  }
  return Object.keys(out).length ? out : null;
}

/** The value of the nearest level that sets a boolean, else the default. */
function nearestFlag(levels: ReadonlyArray<boolean | null | undefined>, fallback: boolean): boolean {
  for (const value of levels) if (typeof value === "boolean") return value;
  return fallback;
}

/**
 * Resolve the chain «система → тест → вопрос в тесте». Each field is taken on its own from the
 * nearest level that sets it, so a question may raise one penalty, switch one axis and inherit the
 * rest. The efficiency threshold has one more level between the two (П4-2): the scenario's own
 * `settings.minEfficiency` — «вопрос в тесте → сценарий → тест → без порога»; `null` on the question
 * lifts every threshold below it.
 *
 * @param testLevel The test's defaults (`tests.sim_scoring_json`).
 * @param questionLevel The question's override in this test (`test_question_scoring.scoring_json`).
 * @param scenarioLevel What the scenario of the question sets (`settings` of its content).
 */
export function resolveSimScoring(
  testLevel?: SimScoringLevel | null,
  questionLevel?: SimScoringLevel | null,
  scenarioLevel?: SimScenarioLevel | null,
): ResolvedSimScoring {
  const penalties = { ...DEFAULT_SIM_PENALTIES } as SimPenalties;
  for (const key of SIM_PENALTY_KEYS) {
    const fromQuestion = questionLevel?.penalties?.[key];
    const fromTest = testLevel?.penalties?.[key];
    if (isShare(fromQuestion)) penalties[key] = fromQuestion;
    else if (isShare(fromTest)) penalties[key] = fromTest;
  }
  const countPartial = nearestFlag([questionLevel?.countPartial, testLevel?.countPartial], true);
  const model = isModel(questionLevel?.model) ? questionLevel.model : isModel(testLevel?.model) ? testLevel.model : "penalties";
  const axes: SimAxesSwitches = {
    efficiency: nearestFlag([questionLevel?.axes?.efficiency, testLevel?.axes?.efficiency], DEFAULT_SIM_AXES.efficiency),
    time: nearestFlag([questionLevel?.axes?.time, testLevel?.axes?.time], DEFAULT_SIM_AXES.time),
  };
  const fromQuestion = questionLevel?.minEfficiency;
  const minEfficiency = fromQuestion === null
    ? null
    : isThreshold(fromQuestion)
      ? fromQuestion
      : isThreshold(scenarioLevel?.minEfficiency)
        ? scenarioLevel.minEfficiency
        : isThreshold(testLevel?.minEfficiency)
          ? testLevel.minEfficiency
          : null;
  const graded = nearestFlag([questionLevel?.graded, testLevel?.graded], true);
  const checks = validChecks(questionLevel?.checks);
  return { kind: "simulation", model, penalties, countPartial, axes, minEfficiency, graded, ...(checks ? { checks } : {}) };
}
