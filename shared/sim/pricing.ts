/**
 * @module shared/sim/pricing
 *
 * How a test prices a scenario, in one word. The «Оценка» tab of the test and the analytics of the
 * question name it with the same labels, so the author never reads «Штрафы» about a test that
 * grades by axes.
 *
 * Pure and framework-free.
 */
import type { SimScoringModel } from "./scoring";

/**
 * - `penalties` — the goal share minus the penalties;
 * - `axes` — the product of the axes;
 * - `simulation` — the test uses the scenario as a simulation, the run is not graded;
 * - `research` — the scenario has no goal, there is nothing to grade.
 */
export type SimPricing = "penalties" | "axes" | "simulation" | "research";

/** The label of «Цена ответа»; a new pricing without a label does not compile. */
export const SIM_PRICING_LABEL: Readonly<Record<SimPricing, string>> = Object.freeze({
  penalties: "Штрафы",
  axes: "По осям",
  simulation: "Как симуляция",
  research: "Не оценивается",
});

/**
 * How the test prices the scenario.
 *
 * @param hasGoal Whether the scenario has a goal (`scenarioHasGoal`); without one nothing is graded,
 *   whatever the test says.
 * @param scoring The resolved scoring of the question in the test (`resolveSimScoring`); a field
 *   the stored value does not carry reads as the system default — graded, by penalties.
 */
export function simPricingOf(hasGoal: boolean, scoring: { graded?: boolean | null; model?: SimScoringModel | null }): SimPricing {
  if (!hasGoal) return "research";
  if (scoring.graded === false) return "simulation";
  return scoring.model ?? "penalties";
}
