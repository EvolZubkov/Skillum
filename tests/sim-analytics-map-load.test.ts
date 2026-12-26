/**
 * @module tests/sim-analytics-map-load
 * @description Step П6, task 4 (П6-8, П6-7): reading the traces of the «Карта» tab — `simulation-map-load`. The last
 * 500 runs with a stored trace are read; the view is cached by the selection and the chunks, so a new chunk or another
 * selection builds it again; a run without chunks older than the retention term is «удалён по сроку»; a device cut
 * counts and reads only the runs of its device. The storage is mocked: what is read is counted.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { gzipSync } from "node:zlib";
import { ChunkBuilder } from "@shared/sim/trace-codec";
import type { SimTraceRunPresence, StoredSimTraceChunk } from "../server/storage/sim-traces-repository";

const stored = vi.hoisted(() => ({ presence: [] as SimTraceRunPresence[], chunkCalls: [] as unknown[][], chunks: [] as StoredSimTraceChunk[] }));
vi.mock("../server/storage", () => ({
  storage: {
    getSimTracePresence: () => Promise.resolve(stored.presence),
    getSimTraceChunks: (...args: unknown[]) => {
      stored.chunkCalls.push(args);
      return Promise.resolve(stored.chunks);
    },
  },
}));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { resetMapCache, simulationMapOf, type MapRequest, type MapSourceFact } from "../server/services/analytics/simulation-map-load";
// eslint-disable-next-line import/first
import { MAP_RUNS_LIMIT } from "../server/services/analytics/simulation-map";
// eslint-disable-next-line import/first
import { exampleE1, exampleTwoDevices } from "./helpers/sim-example";
// eslint-disable-next-line import/first
import { startRun } from "./helpers/sim-drive";

const scenario = exampleE1();
const answer = (() => {
  const { run } = startRun(scenario);
  run.exit();
  return run.result();
})();

/** A run started `i` minutes after the base. */
const started = (i: number) => new Date(Date.UTC(2026, 11, 1, 10, i)).toISOString();

function fact(i: number): MapSourceFact {
  return { answer, earnedPoints: null, possiblePoints: null, latencyMs: null, run: { attemptId: `a${i}`, runStartedAt: started(i) } };
}

function present(i: number, chunks = 1): SimTraceRunPresence {
  return { owner: { attemptId: `a${i}` }, runStartedAt: started(i), chunks, maxSeq: chunks - 1, final: true, truncated: false, bytes: 100 * chunks };
}

function chunkRow(i: number): StoredSimTraceChunk {
  const b = new ChunkBuilder(started(i), 0);
  b.add({ t: 10, kind: "click", x: 5, y: 5 });
  const c = b.build(true, false);
  return { owner: { attemptId: `a${i}` }, runStartedAt: started(i), seq: 0, final: true, truncated: false, encoding: "gzip", body: gzipSync(Buffer.from(JSON.stringify(c), "utf8")) };
}

const request = (extra: Partial<MapRequest> = {}): MapRequest => ({
  testId: "t", questionId: "q", selection: "", device: null, state: null, retentionDays: 365, now: new Date(Date.UTC(2026, 11, 25)), ...extra,
});

beforeEach(() => {
  resetMapCache();
  stored.presence = [];
  stored.chunks = [];
  stored.chunkCalls = [];
});

describe("след карты: что читается", () => {
  it("читаются последние 500 прогонов со следом; вид говорит, сколько записано", async () => {
    const facts = Array.from({ length: MAP_RUNS_LIMIT + 20 }, (_, i) => fact(i));
    stored.presence = facts.map((_, i) => present(i));
    const view = await simulationMapOf(scenario, facts, request());
    const asked = stored.chunkCalls[0][1] as Array<{ runStartedAt: string }>;
    expect(asked).toHaveLength(MAP_RUNS_LIMIT);
    expect(asked[0].runStartedAt).toBe(started(MAP_RUNS_LIMIT + 19));
    expect(asked.some((r) => r.runStartedAt === started(0))).toBe(false);
    expect(view.traced).toBe(MAP_RUNS_LIMIT + 20);
  });

  it("разрез по устройству считает и читает только прогоны этого устройства", async () => {
    const two = exampleTwoDevices();
    const played = (device: string) => {
      const { run } = startRun(two, { device });
      run.exit();
      return run.result();
    };
    const facts = [0, 1, 2].map((i) => ({ ...fact(i), answer: played(i === 0 ? "laptop" : two.variants[0].id) }));
    stored.presence = facts.map((_, i) => present(i));
    const view = await simulationMapOf(two, facts, request({ device: "laptop" }));
    const asked = stored.chunkCalls[0][1] as Array<{ runStartedAt: string }>;
    expect(asked.map((r) => r.runStartedAt)).toEqual([started(0)]);
    expect(view.traced).toBe(1);
    expect(view.runs).toBe(1);
  });

  it("прогон без кусков старше срока хранения — «удалён по сроку», моложе — «не записан» (веб) или «из пакета»", async () => {
    const old = { ...fact(1), run: { attemptId: "old", runStartedAt: "2025-01-01T00:00:00.000Z" } };
    const view = await simulationMapOf(scenario, [old, fact(2)], request());
    expect(view.noTrace).toEqual({ fromPackage: 0, fromLms: 0, expired: 1, notRecorded: 1 });
  });
});

describe("кэш карты", () => {
  it("тот же запрос — из памяти; новый кусок и другие условия — заново", async () => {
    stored.presence = [present(1)];
    stored.chunks = [chunkRow(1)];
    await simulationMapOf(scenario, [fact(1)], request());
    await simulationMapOf(scenario, [fact(1)], request());
    expect(stored.chunkCalls).toHaveLength(1);
    stored.presence = [present(1, 2)];
    await simulationMapOf(scenario, [fact(1)], request());
    expect(stored.chunkCalls).toHaveLength(2);
    await simulationMapOf(scenario, [fact(1)], request({ selection: "group=g1" }));
    expect(stored.chunkCalls).toHaveLength(3);
  });
});
