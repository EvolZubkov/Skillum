/**
 * @module features/sim-editor/routes/use-optimum
 * @description The route numbers of the shown device, computed in a Web Worker (decision Э7-8): the computation starts
 * a short while after the last edit, a newer edit cancels the one still running (the worker is stopped and started
 * again), and while it runs the window shows «Считается…». Where there is no `Worker` (tests) the same function runs on
 * the thread after the delay.
 */
import { useEffect, useRef, useState } from "react";
import type { Scenario } from "@shared/sim/contract";
import { deviceOptimum, type DeviceOptimum } from "./optimum-calc";
import type { OptimumAnswer, OptimumRequest } from "./optimum-worker";

/** The delay after the last edit before a computation starts, ms. */
export const OPTIMUM_DELAY = 400;

/** The state of the numbers. */
export type OptimumState =
  | { status: "idle" }
  | { status: "busy" }
  | { status: "done"; result: DeviceOptimum }
  | { status: "error"; reason: string };

/**
 * Starts a worker of the route numbers.
 *
 * @returns The worker, or `null` where workers are not available.
 */
function startWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  try {
    return new Worker(new URL("./optimum-worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null;
  }
}

/**
 * The route numbers of a device, kept up to date with the document.
 *
 * @param scenario - The document.
 * @param device - The device; `undefined` — nothing to compute.
 * @param enabled - Compute at all: only while a part of the window shows the numbers.
 * @returns The state.
 */
export function useOptimum(scenario: Scenario, device: string | undefined, enabled: boolean): OptimumState {
  const [state, setState] = useState<OptimumState>({ status: "idle" });
  const worker = useRef<Worker | null>(null);
  const busy = useRef(false);
  const rev = useRef(0);

  useEffect(() => () => { worker.current?.terminate(); worker.current = null; }, []);

  useEffect(() => {
    if (!enabled || !device || !scenario.variants.some((v) => v.id === device && (v.routes ?? []).length > 0)) {
      setState({ status: "idle" });
      return;
    }
    const mine = ++rev.current;
    setState({ status: "busy" });
    const timer = window.setTimeout(() => {
      // A newer edit stops the computation still running: its answer would describe an older document.
      if (busy.current && worker.current) { worker.current.terminate(); worker.current = null; }
      if (!worker.current) worker.current = startWorker();
      const w = worker.current;
      if (!w) {
        try { setState({ status: "done", result: deviceOptimum(scenario, device) }); } catch (e) { setState({ status: "error", reason: e instanceof Error ? e.message : String(e) }); }
        return;
      }
      busy.current = true;
      w.onmessage = (e: MessageEvent<OptimumAnswer>) => {
        if (e.data.rev !== rev.current) return;
        busy.current = false;
        setState("result" in e.data ? { status: "done", result: e.data.result } : { status: "error", reason: e.data.error });
      };
      w.onerror = () => { busy.current = false; setState({ status: "error", reason: "расчёт прервался" }); };
      const req: OptimumRequest = { rev: mine, scenario, device };
      w.postMessage(req);
    }, OPTIMUM_DELAY);
    return () => window.clearTimeout(timer);
  }, [scenario, device, enabled]);

  return state;
}
