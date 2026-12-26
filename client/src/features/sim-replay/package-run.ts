/**
 * @module features/sim-replay/package-run
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 7; П6-10): the run of a scenario question in the package the
 * debug player (PRD-18) plays, read for a replay. The package lives in a same-origin frame; its `TBSimRun` holds the
 * full result of each run of this session and, once the debug player asked for it (`collectTrace`), the chunks of its
 * trace in the frame's memory. The scenario is the one the package played, from its delivered questions; its media
 * addresses are files of the package, so they are resolved against the frame's address for a view mounted outside it.
 */
import type { SimResult } from "@shared/sim/contract";
import type { TraceWireChunk } from "@shared/sim/trace-codec";
import type { ReadTrace } from "@shared/sim/trace-read";
import type { ScenarioInput } from "@shared/sim/upgrade";

import { readMemoryTrace } from "./memory-trace";

/** What the package's `TBSimRun` gives the debug player. */
interface PackageSimRun {
  collectTrace?: () => void;
  protocolFor?: (questionId: string) => { running: boolean; result: SimResult } | null;
  traceChunksFor?: (questionId: string) => readonly TraceWireChunk[] | null;
}

/** The package window as the debug player reads it. */
type PackageWindow = Window & {
  TBSimRun?: PackageSimRun;
  state?: { flatQuestions?: Array<{ question?: { id?: string; data?: { scenario?: unknown } } }> };
};

/** A run of the package, ready for the replay view. */
export interface PackageRunReplay {
  scenario: ScenarioInput;
  answer: SimResult;
  trace: ReadTrace | null;
  mediaUrl: (file: string) => string;
}

/**
 * Ask the package to keep the trace of its scenario runs in the frame's memory. Idempotent; a package built before
 * step П6 has no such call and records nothing.
 *
 * @param win The package window.
 */
export function collectPackageTraces(win: Window | null): void {
  try {
    (win as PackageWindow | null)?.TBSimRun?.collectTrace?.();
  } catch {
    // A frame being replaced: the next tick asks again.
  }
}

/**
 * The finished run of a scenario question of this session, with its trace.
 *
 * @param win The package window.
 * @param questionId The question.
 * @returns The run; `null` — no finished run, or the package does not give one.
 */
export async function packageRunReplay(win: Window | null, questionId: string): Promise<PackageRunReplay | null> {
  try {
    const pkg = win as PackageWindow | null;
    const run = pkg?.TBSimRun?.protocolFor?.(questionId) ?? null;
    if (!pkg || !run || run.running || !Array.isArray(run.result?.events)) return null;
    const scenario = (pkg.state?.flatQuestions ?? []).find((fq) => fq.question?.id === questionId)?.question?.data?.scenario;
    if (!scenario || typeof scenario !== "object") return null;
    const chunks = pkg.TBSimRun?.traceChunksFor?.(questionId) ?? [];
    const base = pkg.location.href;
    return {
      scenario: scenario as ScenarioInput,
      answer: run.result,
      trace: await readMemoryTrace(run.result.startedAt, chunks),
      mediaUrl: (file) => {
        try {
          return new URL(file, base).href;
        } catch {
          return file;
        }
      },
    };
  } catch {
    return null;
  }
}
