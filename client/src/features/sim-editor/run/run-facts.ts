/**
 * @module features/sim-editor/run/run-facts
 * @description What the result card of the author's test run says beyond the outcome (cards 11.4, 11.5; decisions
 * Э7-8, Э7-12): the analysis of `shared/sim/analysis` — the cost of the run, the route recognised, the optimum,
 * efficiency and lostness — plus the two scene counts the research result shows: scenes entered and scenes of the best
 * path. One search of the optimum serves both: the device view is cached by `playable`, its optimum by
 * `optimumOfView`. Plain data, so that it crosses the boundary of the Web Worker.
 */
import type { Scenario, SimResult } from "@shared/sim/contract";
import { analyzeRun, optimumOfView, type RunAnalysis } from "@shared/sim/analysis";
import { playable } from "@shared/sim/variant";

/** The facts of one run. */
export interface RunFacts {
  analysis: RunAnalysis;
  /** Scenes entered, repeats counted (`S` of the lostness). */
  entered: number;
  /** Distinct scenes of the best path (`R` of the lostness); `null` — no best path. */
  bestScenes: number | null;
}

/**
 * Computes the facts of a run.
 *
 * @param s - The window's document the run played.
 * @param result - The run.
 * @returns The facts.
 */
export function runFacts(s: Scenario, result: SimResult): RunFacts {
  const play = playable(s, result.device);
  const analysis = analyzeRun(play, result);
  const best = optimumOfView(play).best;
  return {
    analysis,
    entered: result.events.filter((e) => e.type === "enter").length,
    bestScenes: best ? new Set(best.scenes).size : null,
  };
}
