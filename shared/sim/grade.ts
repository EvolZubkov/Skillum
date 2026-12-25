/**
 * @module shared/sim/grade
 *
 * How a finished «Сценарий в ИС» run is graded inside a test (step П4, v2-design.md, 4.2–4.3) — ONE
 * module for both hosts: the web player and the server import it, the SCORM package reaches it through
 * the shared bundle (`TBTemplate`, `shared/template/runtime-entry`), so the grade cannot differ between a
 * browser and an LMS.
 *
 * Two steps, apart on purpose:
 *
 * - {@link gradeSimRun} — at the end of the run, with the scenario at hand: recognises the route, takes
 *   the optimum and, when the test grades by axes, computes the four axes. They are written INTO the
 *   result, so everything after it — `cmi.suspend_data`, telemetry, the server — reads the grade
 *   without the scenario.
 * - {@link simulationScore} — the share of the price, from the result alone: by axes `Р × Э × Т × В`,
 *   by penalties `simulationRatio` exactly as before П4.
 *
 * The optimum is baked (П4-8): {@link bakeOptimum} runs the search — up to 100 000 states a route — once
 * per question content on the server; the player never searches.
 *
 * Pure and framework-free.
 */
import type { SimResult } from "./contract";
import { analyzeRun, axesOf, axesRatio, optimumOfView, viewOfOptimum, type OptimumView, type SimAxes } from "./analysis";
import { DEFAULT_SIM_PENALTIES, isGradedRun, simulationRatio, type ResolvedSimScoring, type SimPenalties } from "./scoring";
import { isJudgedResult } from "./goal";
import { asScenario, type ScenarioInput } from "./upgrade";
import { playable, type PlayableScenario } from "./variant";

export type { OptimumView } from "./analysis";

/** The baked optimum of a scenario: one {@link OptimumView} per device (`variants[].id`). */
export type BakedOptimum = Record<string, OptimumView>;

/**
 * Search the optimum of every device of a scenario.
 *
 * @param scenario A version 3 scenario.
 * @throws ScenarioReadError when the scenario is not a version 3 one.
 */
export function bakeOptimum(scenario: ScenarioInput): BakedOptimum {
  const s = asScenario(scenario);
  const baked: BakedOptimum = {};
  for (const variant of s.variants) baked[variant.id] = viewOfOptimum(optimumOfView(playable(s, variant.id)));
  return baked;
}

/**
 * The scoring a grade reads: the resolved value the test context bakes into a scenario question.
 * Older bakes lack the fields of П4; then the run is graded by penalties.
 */
export type SimScoringInput = Partial<Pick<ResolvedSimScoring, "model" | "countPartial" | "minEfficiency" | "graded" | "checks">> & {
  penalties?: Partial<SimPenalties> | null;
  /** Axis switches; a missing switch takes the system default (`DEFAULT_SIM_AXES`). */
  axes?: Partial<ResolvedSimScoring["axes"]> | null;
};

/**
 * Does the test judge a run of this scenario (П4б-2): the test grades it (`graded`, absent — yes)
 * AND the scenario has a goal. What the host passes to the run as `RunOptions.judged`.
 *
 * @param play The scenario or its device view.
 * @param scoring The resolved scoring of the question in the test; absent — graded.
 */
export function judgesRun(play: { hasGoal: boolean }, scoring?: Pick<SimScoringInput, "graded"> | null): boolean {
  return play.hasGoal && scoring?.graded !== false;
}

/**
 * Enrich a finished run with what grading needs (П4-6): the route, the optimum and — only when the test
 * grades by axes — the four axes. Axes already in the result are dropped and recomputed: whoever calls
 * this (the player, the server after replaying the protocol) owns the grade.
 *
 * A run that did not judge its goal (step П4б: the test uses the scenario as a simulation, or the
 * scenario has no goal) gets the route and the optimum but no axes: it is not graded. A scenario
 * that cannot be read leaves the result as it is.
 *
 * @param scenario The scenario of the question, or the device view played.
 * @param result The finished run.
 * @param scoring The resolved scoring of the question in the test; `null` — none known (penalties).
 * @param optimum The baked optimum; absent — searched.
 */
export function gradeSimRun(
  scenario: ScenarioInput | PlayableScenario,
  result: SimResult,
  scoring?: SimScoringInput | null,
  optimum?: BakedOptimum | null,
): SimResult {
  const { axes: _ignored, ...run } = result;
  let play: PlayableScenario;
  try {
    play = playable(scenario, result.device);
  } catch {
    return run;
  }
  const byAxes = scoring?.model === "axes";
  const analysis = analyzeRun(play, run, {
    // The threshold gates by path efficiency: with that axis switched off the test said the length of
    // the path does not matter, and a gate on it would contradict the switch.
    threshold: byAxes ? (scoring?.axes?.efficiency === false ? null : (scoring?.minEfficiency ?? null)) : undefined,
    optimum: optimum?.[play.deviceId] ?? null,
  });
  const graded: SimResult = {
    ...run,
    route: analysis.route ? { id: analysis.route.id, title: analysis.route.title } : null,
    optimum: analysis.optimum,
  };
  if (!byAxes || !scoring || !isJudgedResult(run)) return graded;
  return {
    ...graded,
    axes: axesOf(
      run,
      analysis,
      {
        countPartial: scoring.countPartial ?? true,
        penalties: { ...DEFAULT_SIM_PENALTIES, ...(scoring.penalties ?? {}) },
        efficiency: scoring.axes?.efficiency ?? true,
        time: scoring.axes?.time ?? false,
      },
      play.settings.normSeconds,
    ),
  };
}

/** Four finite axes in [0; 1] — what a grade by axes can be computed from. */
export function isSimAxes(value: unknown): value is SimAxes {
  if (typeof value !== "object" || value === null) return false;
  const a = value as Record<string, unknown>;
  return ["result", "efficiency", "accuracy", "time"].every(
    (k) => typeof a[k] === "number" && Number.isFinite(a[k]) && (a[k] as number) >= 0 && (a[k] as number) <= 1,
  );
}

/**
 * The share of the price a run earns under the resolved scoring.
 *
 * By axes — the product of the axes the result carries. A result without axes under the axes model
 * (a run never passed through {@link gradeSimRun}) is graded by penalties rather than zeroed: the
 * outcome and the counters are still true. By penalties — `simulationRatio`, unchanged by П4.
 *
 * @param answer The run result, or anything else for an unanswered question (scores 0).
 * @param scoring The resolved scoring; `null` — the system defaults (penalties).
 */
export function simulationScore(answer: unknown, scoring?: SimScoringInput | null): number {
  if (!isGradedRun(answer)) return 0;
  if (scoring?.model === "axes") {
    const axes = (answer as { axes?: unknown }).axes;
    if (isSimAxes(axes)) return axesRatio(axes);
  }
  return simulationRatio(
    answer,
    scoring?.penalties ? { ...DEFAULT_SIM_PENALTIES, ...scoring.penalties } : DEFAULT_SIM_PENALTIES,
    scoring?.countPartial ?? true,
  );
}
