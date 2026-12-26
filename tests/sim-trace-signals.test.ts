/**
 * @module tests/sim-trace-signals
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 2, П6-17): distractions and pastes of a run from its trace —
 * `server/services/analytics/simulation-signals`. Time away and out of full screen, a paste after a copy in the run
 * and without one, the «Скопировать» operation of the protocol, the task text copied and pasted; the per-run memory
 * keyed by what is stored.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { gzipSync } from "node:zlib";
import { ChunkBuilder, type TraceEvent } from "@shared/sim/trace-codec";
import { readTrace } from "@shared/sim/trace-read";
import type { SimEvent } from "@shared/sim/contract";
import type { SimTraceRunPresence, StoredSimTraceChunk } from "../server/storage/sim-traces-repository";

const db = vi.hoisted(() => ({ presence: [] as SimTraceRunPresence[], chunks: [] as StoredSimTraceChunk[], loads: 0 }));
vi.mock("../server/storage", () => ({
  storage: {
    getSimTracePresence: () => Promise.resolve(db.presence),
    getSimTraceChunks: () => {
      db.loads += 1;
      return Promise.resolve(db.chunks);
    },
  },
}));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { resetSignalsCache, runSignals, signalsOfRuns } from "../server/services/analytics/simulation-signals";

const RUN = "2026-12-25T10:00:00.000Z";

function trace(events: TraceEvent[]) {
  const b = new ChunkBuilder(RUN, 0);
  for (const e of events) b.add(e);
  return readTrace(RUN, [b.build(true, false)]);
}

describe("признаки прогона", () => {
  it("уход со вкладки и выход из полного экрана — с длительностью; не вернулся — до конца следа", () => {
    const s = runSignals(trace([
      { t: 1_000, kind: "hidden" },
      { t: 41_000, kind: "visible" },
      { t: 50_000, kind: "fullscreenExit" },
      { t: 56_000, kind: "fullscreenEnter" },
      { t: 60_000, kind: "hidden" },
      { t: 70_000, kind: "fullscreenExit" },
      { t: 80_000, kind: "end", a: "exited" },
    ]), null);
    expect(s.awayMs).toBe(40_000 + 20_000);
    expect(s.awayCount).toBe(2);
    expect(s.fullscreenExits).toBe(2);
    expect(s.fullscreenOutMs).toBe(6_000 + 10_000);
    expect(s.fullscreenNotReturned).toBe(true);
  });

  it("вставка без копирования — не из сценария; после копирования в поле или операции протокола — нет", () => {
    expect(runSignals(trace([{ t: 100, kind: "paste", a: "topic" }]), null).foreignPasteFields).toEqual(["topic"]);
    expect(runSignals(trace([{ t: 50, kind: "copy", a: "num" }, { t: 100, kind: "paste", a: "topic" }]), null).foreignPasteFields).toEqual([]);
    expect(runSignals(trace([{ t: 50, kind: "cut", a: "num" }, { t: 100, kind: "paste", a: "topic" }]), null).foreignPasteFields).toEqual([]);
    const protocol: SimEvent[] = [{ t: 80, type: "copy", scene: "form", id: "copy-number" }];
    expect(runSignals(trace([{ t: 100, kind: "paste", a: "topic" }]), protocol).foreignPasteFields).toEqual([]);
    // Копирование ПОСЛЕ вставки её не оправдывает; повторные вставки в то же поле — одно поле.
    const late = runSignals(trace([{ t: 100, kind: "paste", a: "topic" }, { t: 120, kind: "paste", a: "topic" }, { t: 200, kind: "copy", a: "num" }]), null);
    expect(late.foreignPasteFields).toEqual(["topic"]);
  });

  it("копирование вне полей — текст задания; поля, куда его вставили", () => {
    const s = runSignals(trace([
      { t: 10, kind: "copy" },
      { t: 20, kind: "paste", a: "num" },
      { t: 30, kind: "paste", a: "topic" },
      { t: 40, kind: "paste", a: "num" },
    ]), null);
    expect(s.taskCopy).toBe(true);
    expect(s.taskPasteFields).toEqual(["num", "topic"]);
    expect(s.foreignPasteFields).toEqual([]);
    expect(runSignals(trace([{ t: 10, kind: "copy", a: "num" }]), null).taskCopy).toBe(false);
  });

  it("прогон без отвлечений — пустые признаки", () => {
    expect(runSignals(trace([{ t: 0, kind: "state", a: "s", b: "" }, { t: 900, kind: "click", x: 1, y: 1 }]), null)).toEqual({
      awayMs: 0, awayCount: 0, fullscreenExits: 0, fullscreenOutMs: 0, fullscreenNotReturned: false,
      foreignPasteFields: [], taskCopy: false, taskPasteFields: [],
    });
  });
});

describe("признаки набора прогонов", () => {
  const owner = { attemptId: "a1" };
  const body = (events: TraceEvent[], final = true) => {
    const b = new ChunkBuilder(RUN, 0);
    for (const e of events) b.add(e);
    return gzipSync(Buffer.from(JSON.stringify(b.build(final, false)), "utf8"));
  };

  beforeEach(() => {
    resetSignalsCache();
    db.loads = 0;
    db.presence = [{ owner, runStartedAt: RUN, chunks: 1, maxSeq: 0, final: true, truncated: false, bytes: 10 }];
    db.chunks = [{ owner, runStartedAt: RUN, seq: 0, final: true, truncated: false, encoding: "gzip", body: body([{ t: 5, kind: "hidden" }, { t: 65, kind: "visible" }]) }];
  });

  it("признаки по ключу прогона; прогона без следа в ответе нет", async () => {
    const out = await signalsOfRuns("q1", [
      { ...owner, runStartedAt: RUN, protocol: null },
      { scormAttemptId: "s1", runStartedAt: RUN, protocol: null },
    ]);
    expect([...out.keys()]).toEqual([`a:a1:${RUN}`]);
    expect(out.get(`a:a1:${RUN}`)?.awayMs).toBe(60);
  });

  it("второй раз след не читается; новый кусок — читается заново", async () => {
    const runs = [{ ...owner, runStartedAt: RUN, protocol: null }];
    await signalsOfRuns("q1", runs);
    await signalsOfRuns("q1", runs);
    expect(db.loads).toBe(1);
    db.presence = [{ ...db.presence[0], chunks: 2, maxSeq: 1, bytes: 20 }];
    await signalsOfRuns("q1", runs);
    expect(db.loads).toBe(2);
  });

  it("пустой набор — ни одного запроса", async () => {
    expect((await signalsOfRuns("q1", [])).size).toBe(0);
    expect(db.loads).toBe(0);
  });
});
