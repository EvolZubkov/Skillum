/**
 * @module tests/sim-trace-load
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 1): loading stored trace chunks for analytics —
 * `server/services/analytics/sim-trace-load`. Gzip and JSON bodies decode with `node:zlib`; a damaged or foreign body
 * becomes a gap of its run instead of an error; chunks are grouped by run, the owner kind kept apart.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { gzipSync } from "node:zlib";
import { ChunkBuilder, type TraceChunk, type TraceEvent } from "@shared/sim/trace-codec";
import type { StoredSimTraceChunk } from "../server/storage/sim-traces-repository";

const stored = vi.hoisted(() => ({ rows: [] as StoredSimTraceChunk[], calls: [] as unknown[][] }));
vi.mock("../server/storage", () => ({
  storage: {
    getSimTraceChunks: (...args: unknown[]) => {
      stored.calls.push(args);
      return Promise.resolve(stored.rows);
    },
  },
}));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { decodeStoredTraceChunk, loadRunTraces } from "../server/services/analytics/sim-trace-load";

const RUN = "2026-12-25T10:00:00.000Z";

function chunk(run: string, seq: number, events: TraceEvent[], final = false): TraceChunk {
  const b = new ChunkBuilder(run, seq);
  for (const e of events) b.add(e);
  return b.build(final, false);
}

const gz = (c: unknown) => gzipSync(Buffer.from(JSON.stringify(c), "utf8"));
const js = (c: unknown) => Buffer.from(JSON.stringify(c), "utf8");

function row(owner: StoredSimTraceChunk["owner"], c: TraceChunk, encoding: "gzip" | "json" = "gzip", body?: Buffer): StoredSimTraceChunk {
  return { owner, runStartedAt: c.run, seq: c.seq, final: c.final, truncated: false, encoding, body: body ?? (encoding === "gzip" ? gz(c) : js(c)) };
}

beforeEach(() => {
  stored.rows = [];
  stored.calls = [];
});

describe("тело хранимого куска", () => {
  const c = chunk(RUN, 0, [{ t: 0, kind: "state", a: "s", b: "" }], true);

  it("gzip и JSON читаются в тот же кусок", () => {
    expect(decodeStoredTraceChunk("gzip", gz(c))).toEqual(c);
    expect(decodeStoredTraceChunk("json", js(c))).toEqual(c);
  });

  it("битое сжатие, не JSON и чужая версия — null, не ошибка", () => {
    expect(decodeStoredTraceChunk("gzip", Buffer.from([1, 2, 3, 4]))).toBeNull();
    expect(decodeStoredTraceChunk("json", Buffer.from("{не json", "utf8"))).toBeNull();
    expect(decodeStoredTraceChunk("gzip", gz({ ...c, v: 2 }))).toBeNull();
    expect(decodeStoredTraceChunk("json", js({ ...c, k: [1, 2] }))).toBeNull();
  });
});

describe("загрузка следа прогонов", () => {
  it("куски раскладываются по прогонам; веб и пакет с тем же ключом прогона не смешиваются", async () => {
    const web = { attemptId: "a1" };
    const pkg = { scormAttemptId: "a1" };
    stored.rows = [
      row(web, chunk(RUN, 0, [{ t: 0, kind: "state", a: "s1", b: "" }])),
      row(web, chunk(RUN, 1, [{ t: 9_000, kind: "end", a: "success" }], true), "json"),
      row(pkg, chunk(RUN, 0, [{ t: 0, kind: "state", a: "s2", b: "" }], true)),
    ];
    const runs = [{ ...web, runStartedAt: RUN }, { ...pkg, runStartedAt: RUN }];
    const traces = await loadRunTraces("q1", runs);
    expect(stored.calls).toEqual([["q1", runs]]);
    expect([...traces.keys()].sort()).toEqual([`a:a1:${RUN}`, `s:a1:${RUN}`]);
    expect(traces.get(`a:a1:${RUN}`)).toMatchObject({ complete: true, end: 9_000 });
    expect(traces.get(`s:a1:${RUN}`)!.events[0].scene).toBe("s2");
  });

  it("повреждённый кусок — разрыв прогона, а не отказ", async () => {
    const web = { attemptId: "a1" };
    const c1 = chunk(RUN, 1, [{ t: 10_000, kind: "click", x: 1, y: 1 }]);
    stored.rows = [
      row(web, chunk(RUN, 0, [{ t: 0, kind: "state", a: "s1", b: "" }])),
      row(web, c1, "gzip", Buffer.from([0x1f, 0x8b, 0, 0])),
      row(web, chunk(RUN, 2, [{ t: 20_000, kind: "end", a: "fail" }], true)),
    ];
    const read = (await loadRunTraces("q1", [{ ...web, runStartedAt: RUN }])).get(`a:a1:${RUN}`)!;
    expect(read.gaps).toEqual([{ seqFrom: 1, seqTo: 1, from: 0, to: 20_000 }]);
    expect(read.final).toBe(true);
  });

  it("прогона без кусков в ответе нет", async () => {
    expect((await loadRunTraces("q1", [{ attemptId: "a9", runStartedAt: RUN }])).size).toBe(0);
  });
});
