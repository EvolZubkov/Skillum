/**
 * @module tests/sim-trace-retention
 * @description Steps П2 and П5 (PLAN_sim_trace.md, П2-8): the daily removal of trace chunks past their test's
 * retention period hands the moment to the repository and never lets a failed pass escape the timer. The SQL itself
 * is covered by `tests/it/sim-traces-repository.it.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const sweep = vi.fn();
vi.mock("../server/storage", () => ({ storage: { sweepExpiredSimTraces: (now: Date) => sweep(now) } }));

import { startSimTraceRetention, sweepSimTraces } from "../server/services/sim-trace-retention";
import { isSimTraceRetentionDays, SIM_TRACE_RETENTION_DEFAULT_DAYS } from "../shared/sim/trace-retention";

afterEach(() => {
  sweep.mockReset();
  vi.useRealTimers();
});

describe("удаление следа по сроку", () => {
  it("проход считает сроки от переданного момента и отдаёт число удалённых", async () => {
    sweep.mockResolvedValue(3);
    const now = new Date("2026-12-25T00:00:00.000Z");
    await expect(sweepSimTraces(now)).resolves.toBe(3);
    expect(sweep).toHaveBeenCalledWith(now);
  });

  it("первый проход — после задержки, потом раз в сутки; сбой прохода не роняет таймер", async () => {
    vi.useFakeTimers();
    sweep.mockRejectedValueOnce(new Error("db down")).mockResolvedValue(0);
    startSimTraceRetention(1000, 24 * 60 * 60_000);
    expect(sweep).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sweep).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
    expect(sweep).toHaveBeenCalledTimes(2);
  });

  it("сроки — закрытый список, умолчание — год", () => {
    expect(SIM_TRACE_RETENTION_DEFAULT_DAYS).toBe(365);
    expect([90, 180, 365, 730, 1095].every(isSimTraceRetentionDays)).toBe(true);
    expect(isSimTraceRetentionDays(100)).toBe(false);
    expect(isSimTraceRetentionDays("365")).toBe(false);
  });
});
