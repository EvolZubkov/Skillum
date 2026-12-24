/**
 * @module features/sim-editor/run/use-run-facts
 * @description The facts of a finished test run, computed in a Web Worker (decisions Э7-8, Э7-12): while it runs the
 * result card reads «Считается…»; a new run stops the worker of the old one. Where there is no `Worker` (tests) the
 * same function runs on the thread.
 */
import { useEffect, useState } from "react";
import type { Scenario, SimResult } from "@shared/sim/contract";
import { runFacts, type RunFacts } from "./run-facts";
import type { RunFactsAnswer, RunFactsRequest } from "./run-facts-worker";

/** The state of the facts. */
export type RunFactsState =
  | { status: "busy" }
  | { status: "done"; facts: RunFacts }
  | { status: "error"; reason: string };

/**
 * Starts a worker of the run facts.
 *
 * @returns The worker, or `null` where workers are not available.
 */
function startWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  try {
    return new Worker(new URL("./run-facts-worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null;
  }
}

/**
 * The facts of a run.
 *
 * @param scenario - The document the run played.
 * @param result - The run; `null` — not finished.
 * @returns The state, `null` while the run goes on.
 */
export function useRunFacts(scenario: Scenario, result: SimResult | null): RunFactsState | null {
  const [state, setState] = useState<RunFactsState | null>(null);
  useEffect(() => {
    if (!result) { setState(null); return undefined; }
    setState({ status: "busy" });
    const w = startWorker();
    if (!w) {
      try { setState({ status: "done", facts: runFacts(scenario, result) }); } catch (e) { setState({ status: "error", reason: e instanceof Error ? e.message : String(e) }); }
      return undefined;
    }
    let live = true;
    w.onmessage = (e: MessageEvent<RunFactsAnswer>) => {
      if (!live) return;
      setState("facts" in e.data ? { status: "done", facts: e.data.facts } : { status: "error", reason: e.data.error });
      w.terminate();
    };
    w.onerror = () => { if (live) setState({ status: "error", reason: "расчёт прервался" }); };
    const req: RunFactsRequest = { scenario, result };
    w.postMessage(req);
    return () => { live = false; w.terminate(); };
  }, [scenario, result]);
  return state;
}
