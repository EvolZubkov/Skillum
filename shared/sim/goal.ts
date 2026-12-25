/**
 * @module shared/sim/goal
 *
 * The goal of a scenario as step П4б reads it (`docs/plans/PLAN_sim_test_decides.md`): whether a
 * scenario has one, the key of each goal check, and whether a stored result was judged.
 *
 * Before П4б a scenario carried its own kind — control or research — and the kind decided whether
 * a run was graded. Now the TEST decides (`graded` of the scoring chain), and the scenario only
 * says what a graded run is judged by: its goal. A scenario without a goal can only be observed.
 * The stored `kind` is not read (П4б-3): a stored research file has no goal and is observed as
 * before, a stored control file has its checks and is graded as before.
 *
 * Pure and framework-free: the SCORM runtime gets it through the `TBTemplate` bundle.
 */
import type { GoalCheck, Outcome, SimResult } from "./contract";

/**
 * The test's overrides of goal checks, by the check's key ({@link goalCheckId}): the weight and the
 * criticality a graded run judges the check with (П4б-8). Lives on the question-in-test level only.
 */
export type SimCheckOverrides = Record<string, { weight?: number; critical?: boolean }>;

/** What {@link scenarioHasGoal} reads: a scenario or its flattened view. */
interface WithGoal {
  goal?: { checks?: readonly unknown[] } | null;
}

/**
 * Does the scenario have a goal — at least one goal check (П4б-2)?
 *
 * @param scenario A version 3 scenario or its playable view; anything else has no goal.
 */
export function scenarioHasGoal(scenario: WithGoal | null | undefined): boolean {
  const checks = scenario?.goal?.checks;
  return Array.isArray(checks) && checks.length > 0;
}

/**
 * The key of a goal check (П4б-9): its own `id`, or `check-<n>` by its position for a check of a
 * stored file written before the field existed.
 *
 * @param check The check.
 * @param index Its position in `goal.checks`, from 0.
 */
export function goalCheckId(check: Pick<GoalCheck, "id">, index: number): string {
  return typeof check.id === "string" && check.id !== "" ? check.id : `check-${index + 1}`;
}

/** The outcomes of a run that did not judge the goal. */
const UNJUDGED: ReadonlySet<Outcome> = new Set<Outcome>(["finale", "declared"]);

/**
 * Was the run judged by its goal (П4б-5)? A result written since П4б says it in `judged`; an
 * older one is read by its outcome — a research finale or «Я закончил» was not judged, every other
 * outcome was.
 *
 * @param result A run result, or its compact cell (`outcome` and, if present, `judged`).
 */
export function isJudgedResult(result: Pick<SimResult, "outcome"> & { judged?: boolean } | null | undefined): boolean {
  if (!result) return false;
  if (typeof result.judged === "boolean") return result.judged;
  return !UNJUDGED.has(result.outcome);
}
