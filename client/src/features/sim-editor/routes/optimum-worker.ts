/**
 * @module features/sim-editor/routes/optimum-worker
 * @description The Web Worker of the route numbers (decision Э7-8): the search for the costs of the routes and the best
 * path runs off the window's thread, which stays responsive during an edit. A message carries the revision, the scenario
 * and the device; the answer carries the same revision, so the window drops an answer to an older edit.
 */
import type { Scenario } from "@shared/sim/contract";
import { deviceOptimum, type DeviceOptimum } from "./optimum-calc";

/** A request to the worker. */
export interface OptimumRequest {
  rev: number;
  scenario: Scenario;
  device: string;
}

/** An answer of the worker: the numbers, or why there are none. */
export type OptimumAnswer = { rev: number; result: DeviceOptimum } | { rev: number; error: string };

const scope = self as unknown as { onmessage: ((e: MessageEvent<OptimumRequest>) => void) | null; postMessage: (a: OptimumAnswer) => void };

scope.onmessage = (e) => {
  const { rev, scenario, device } = e.data;
  try {
    scope.postMessage({ rev, result: deviceOptimum(scenario, device) });
  } catch (err) {
    scope.postMessage({ rev, error: err instanceof Error ? err.message : String(err) });
  }
};
