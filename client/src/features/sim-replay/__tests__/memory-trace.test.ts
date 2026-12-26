/**
 * @module features/sim-replay/__tests__/memory-trace.test
 * @description Step П6, task 7 (П6-10): the trace of an author's run in the window's memory — the chunks the recorder
 * hands over are kept, read back into one stream for the replay, forgotten on a new run; another run's chunks are
 * left out. The run of a package in the debug player: the package is asked to keep its traces, its finished run is
 * read with the scenario it played and the media resolved against the frame's address.
 */
import { describe, expect, it, vi } from "vitest";

import type { SimResult } from "@shared/sim/contract";
import { ChunkBuilder, encodeTraceChunk } from "@shared/sim/trace-codec";

import { memoryTrace, readMemoryTrace } from "../memory-trace";
import { collectPackageTraces, packageRunReplay } from "../package-run";

const RUN = "2026-12-25T10:00:00.000Z";

async function wire(run: string, seq: number, t: number, final: boolean) {
  const b = new ChunkBuilder(run, seq);
  b.add({ t, kind: "move", x: t, y: t });
  return encodeTraceChunk(b.build(final, false), false);
}

describe("след в памяти окна", () => {
  it("куски копятся, читаются одним потоком и забываются", async () => {
    const memory = memoryTrace();
    memory.options.send(await wire(RUN, 0, 10, false));
    memory.options.send(await wire(RUN, 1, 20, true));
    memory.options.send(await wire("2026-12-25T11:00:00.000Z", 0, 30, true));
    const trace = await readMemoryTrace(RUN, memory.chunks());
    expect(trace?.events.map((e) => e.t)).toEqual([10, 20]);
    expect(trace?.complete).toBe(true);
    memory.clear();
    expect(memory.chunks()).toEqual([]);
    expect(await readMemoryTrace(RUN, memory.chunks())).toBeNull();
  });
});

describe("прогон пакета в отладчике", () => {
  const result = { startedAt: RUN, events: [{ t: 0, type: "enter", scene: "s1" }], durationMs: 1000, outcome: "exited" } as unknown as SimResult;

  function packageWindow(running = false) {
    const collectTrace = vi.fn();
    const chunks: unknown[] = [];
    const win = {
      location: { href: "http://localhost/api/tests/t1/debug/play/abc/index.html" },
      state: { flatQuestions: [{ question: { id: "q1", data: { scenario: { meta: { title: "Сценарий" } } } } }] },
      TBSimRun: {
        collectTrace,
        protocolFor: (id: string) => (id === "q1" ? { running, result } : null),
        traceChunksFor: (id: string) => (id === "q1" ? chunks : null),
      },
    };
    return { win: win as unknown as Window, collectTrace, chunks };
  }

  it("пакет просят держать след; завершённый прогон — со сценарием, следом и адресами медиа пакета", async () => {
    const { win, collectTrace, chunks } = packageWindow();
    collectPackageTraces(win);
    expect(collectTrace).toHaveBeenCalledTimes(1);
    chunks.push(await wire(RUN, 0, 10, true));
    const replay = await packageRunReplay(win, "q1");
    expect(replay?.answer).toBe(result);
    expect(replay?.scenario).toEqual({ meta: { title: "Сценарий" } });
    expect(replay?.trace?.events).toHaveLength(1);
    expect(replay?.mediaUrl("media/a.png")).toBe("http://localhost/api/tests/t1/debug/play/abc/media/a.png");
  });

  it("идущий прогон, чужой вопрос и пакет без TBSimRun не воспроизводятся", async () => {
    expect(await packageRunReplay(packageWindow(true).win, "q1")).toBeNull();
    expect(await packageRunReplay(packageWindow().win, "q2")).toBeNull();
    expect(await packageRunReplay({ location: { href: "x" } } as unknown as Window, "q1")).toBeNull();
    expect(() => collectPackageTraces(null)).not.toThrow();
  });
});
