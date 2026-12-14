/**
 * @module features/sim-editor/run/run-facts-worker
 * @description The Web Worker of the run facts (decision Э7-8): recognising the route and searching the optimum of a
 * finished run do not freeze the window. A message carries the scenario and the run; the answer carries the facts, or
 * why there are none.
 */
import type { Scenario, SimResult } from "@shared/sim/contract";
import { runFacts, type RunFacts } from "./run-facts";

/** A request to the worker. */
export interface RunFactsRequest {
  scenario: Scenario;
  result: SimResult;
}

/** An answer of the worker. */
export type RunFactsAnswer = { facts: RunFacts } | { error: string };

const scope = self as unknown as { onmessage: ((e: MessageEvent<RunFactsRequest>) => void) | null; postMessage: (a: RunFactsAnswer) => void };

scope.onmessage = (e) => {
  try {
    scope.postMessage({ facts: runFacts(e.data.scenario, e.data.result) });
  } catch (err) {
    scope.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};
