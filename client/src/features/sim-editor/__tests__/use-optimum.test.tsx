/**
 * @module features/sim-editor/__tests__/use-optimum
 * @description The route numbers hook of the editor window (decision Э7-8): «Считается…» while it waits, a newer edit
 * stops the worker still computing an older document and its late answer is dropped, and without `Worker` the numbers
 * are computed on the thread.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { OPTIMUM_DELAY, useOptimum } from "../routes/use-optimum";
import type { OptimumRequest } from "../routes/optimum-worker";
import { setRouteProps } from "../document/routes";
import { exampleFull } from "../../../../../tests/helpers/sim-example";

const MON = "monitor-wuxga";

/** A stand-in for `Worker`: keeps what it was sent and whether it was stopped. */
class FakeWorker {
  static all: FakeWorker[] = [];
  sent: OptimumRequest[] = [];
  stopped = false;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { FakeWorker.all.push(this); }
  postMessage(m: OptimumRequest) { this.sent.push(m); }
  terminate() { this.stopped = true; }
  /**
   * Answers a request as the real worker would.
   *
   * @param rev - The revision answered.
   */
  answer(rev: number) {
    this.onmessage?.({ data: { rev, result: { device: MON, routes: [], best: { route: "x", cost: rev, actions: 1, scenes: [] } } } } as MessageEvent);
  }
}

describe("useOptimum", { timeout: 60_000 }, () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); FakeWorker.all = []; });

  it("a newer edit stops the worker still computing and its late answer is dropped", () => {
    vi.stubGlobal("Worker", FakeWorker);
    const a = exampleFull();
    const first = a.variants[0].routes![0].id;
    const b = setRouteProps(a, MON, first, { rating: 0.5 })!;
    const { result, rerender } = renderHook(({ s }: { s: Scenario }) => useOptimum(s, MON, true), { initialProps: { s: a } });
    expect(result.current.status).toBe("busy");
    act(() => { vi.advanceTimersByTime(OPTIMUM_DELAY); });
    expect(FakeWorker.all).toHaveLength(1);
    const w1 = FakeWorker.all[0];
    const rev1 = w1.sent[0].rev;
    rerender({ s: b });
    act(() => { vi.advanceTimersByTime(OPTIMUM_DELAY); });
    expect(w1.stopped).toBe(true);
    expect(FakeWorker.all).toHaveLength(2);
    const w2 = FakeWorker.all[1];
    const rev2 = w2.sent[0].rev;
    expect(rev2).toBeGreaterThan(rev1);
    act(() => w2.answer(rev1));
    expect(result.current.status).toBe("busy");
    act(() => w2.answer(rev2));
    expect(result.current).toMatchObject({ status: "done", result: { best: { cost: rev2 } } });
  });

  it("without Worker the numbers are computed on the thread; nothing is computed while hidden", () => {
    vi.stubGlobal("Worker", undefined);
    const s = exampleFull();
    const hidden = renderHook(() => useOptimum(s, MON, false));
    expect(hidden.result.current.status).toBe("idle");
    const { result } = renderHook(() => useOptimum(s, MON, true));
    act(() => { vi.advanceTimersByTime(OPTIMUM_DELAY); });
    expect(result.current.status).toBe("done");
    if (result.current.status === "done") expect(result.current.result.best).not.toBeNull();
  });
});
