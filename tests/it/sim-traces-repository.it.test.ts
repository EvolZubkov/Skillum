/**
 * @module tests/it/sim-traces-repository
 * @description Steps П2 and П5 (PLAN_sim_trace.md, task 3): the store of the full trace of scenario runs on a real
 * database. Idempotent writing rests on unique indexes, the «one owner» rule on a CHECK, deletion with the attempt,
 * the passage and the test on FK cascades, the retention sweep on a join with `tests` — objects that live only in the
 * database, so a mock would prove nothing.
 *
 * Step П6 (PLAN_sim_trace_analytics.md, task 1): reading — the chunks of a set of runs in `seq` order with the exact
 * (owner, run) pairs, and the presence of a trace per run without the bodies.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { createHarness, type Harness } from "./db-harness";

const h = vi.hoisted(() => ({ current: null as Harness | null }));
vi.mock("../../server/db", () => ({
  get db() {
    if (!h.current) throw new Error("harness not initialized");
    return h.current.db;
  },
}));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { SimTracesRepository, type SimTraceChunkInput } from "../../server/storage/sim-traces-repository";

let repo: SimTracesRepository;

beforeAll(async () => {
  h.current = await createHarness();
  repo = new SimTracesRepository();
});

afterAll(async () => {
  await h.current?.close();
  h.current = null;
});

beforeEach(async () => {
  await h.current!.reset();
  const c = h.current!.client;
  await c.exec(`
    INSERT INTO tests (id, title, overall_pass_rule_json) VALUES ('t1', 'Тест', '{}'), ('t2', 'Другой', '{}');
    INSERT INTO attempts (id, user_id, test_id, variant_json, started_at) VALUES ('a1', 'u1', 't1', '{}', now());
    INSERT INTO scorm_attempts (id, started_at, last_activity_at) VALUES ('s1', now(), now());
  `);
});

const chunk = (extra: Partial<SimTraceChunkInput> = {}): SimTraceChunkInput => ({
  testId: "t1",
  attemptId: "a1",
  questionId: "q1",
  runStartedAt: "2026-12-25T10:00:00.000Z",
  seq: 0,
  final: false,
  truncated: false,
  encoding: "gzip",
  body: Buffer.from([1, 2, 3, 4]),
  receivedAt: new Date("2026-12-25T10:00:10Z"),
  ...extra,
});

const count = async () => Number((await h.current!.client.query<{ n: string }>("SELECT count(*) AS n FROM sim_traces")).rows[0].n);

describe("хранение следа", () => {
  it("повтор куска — не вторая строка; размер прогона — сумма тел", async () => {
    expect(await repo.storeChunk(chunk())).toBe("stored");
    expect(await repo.storeChunk(chunk())).toBe("duplicate");
    expect(await repo.storeChunk(chunk({ seq: 1, body: Buffer.alloc(10) }))).toBe("stored");
    expect(await count()).toBe(2);
    expect(await repo.runBytes({ attemptId: "a1" }, "q1", "2026-12-25T10:00:00.000Z")).toBe(14);
    expect(await repo.runBytes({ attemptId: "a1" }, "q1", "другой прогон")).toBe(0);
  });

  it("кусок пакета живёт рядом с куском веба с тем же номером", async () => {
    await repo.storeChunk(chunk());
    await repo.storeChunk(chunk({ attemptId: undefined, scormAttemptId: "s1" }));
    expect(await count()).toBe(2);
    expect(await repo.runBytes({ scormAttemptId: "s1" }, "q1", "2026-12-25T10:00:00.000Z")).toBe(4);
  });

  it("ровно один владелец: обоих или ни одного база не примет", async () => {
    await expect(repo.storeChunk(chunk({ scormAttemptId: "s1" }))).rejects.toThrow();
    await expect(
      h.current!.client.query(
        "INSERT INTO sim_traces (id, test_id, question_id, run_started_at, seq, encoding, bytes, body, received_at) VALUES ('x', 't1', 'q1', 'r', 0, 'json', 1, '\\x00', now())",
      ),
    ).rejects.toThrow();
  });

  it("удаление попытки, прохождения и теста уносит след", async () => {
    await repo.storeChunk(chunk());
    await repo.storeChunk(chunk({ attemptId: undefined, scormAttemptId: "s1" }));
    await h.current!.client.exec("DELETE FROM attempts WHERE id = 'a1'");
    expect(await count()).toBe(1);
    await h.current!.client.exec("DELETE FROM scorm_attempts WHERE id = 's1'");
    expect(await count()).toBe(0);
    await h.current!.client.exec("INSERT INTO scorm_attempts (id, started_at, last_activity_at) VALUES ('s2', now(), now())");
    await repo.storeChunk(chunk({ attemptId: undefined, scormAttemptId: "s2" }));
    await h.current!.client.exec("DELETE FROM tests WHERE id = 't1'");
    expect(await count()).toBe(0);
  });

  it("удаление по сроку своего теста; сокращение срока касается собранного раньше", async () => {
    await h.current!.client.exec("INSERT INTO attempts (id, user_id, test_id, variant_json, started_at) VALUES ('a2', 'u1', 't2', '{}', now())");
    await repo.storeChunk(chunk({ receivedAt: new Date("2026-01-01T00:00:00Z") }));
    await repo.storeChunk(chunk({ seq: 1, receivedAt: new Date("2026-12-01T00:00:00Z") }));
    await repo.storeChunk(chunk({ testId: "t2", attemptId: "a2", receivedAt: new Date("2026-01-01T00:00:00Z") }));
    await h.current!.client.exec("UPDATE tests SET sim_trace_retention_days = 90 WHERE id = 't1'");
    const now = new Date("2026-12-25T00:00:00Z");
    expect(await repo.sweepExpired(now)).toBe(1);
    expect(await count()).toBe(2);
    await h.current!.client.exec("UPDATE tests SET sim_trace_retention_days = 1 WHERE id = 't1'");
    expect(await repo.sweepExpired(now)).toBe(1);
    expect(await count()).toBe(1);
  });
});

describe("чтение следа (П6, задача 1)", () => {
  const R1 = "2026-12-25T10:00:00.000Z";
  const R2 = "2026-12-25T11:00:00.000Z";

  beforeEach(async () => {
    await h.current!.client.exec("INSERT INTO attempts (id, user_id, test_id, variant_json, started_at) VALUES ('a2', 'u1', 't1', '{}', now())");
    await repo.storeChunk(chunk({ seq: 2, final: true, truncated: true, body: Buffer.from([9]) }));
    await repo.storeChunk(chunk({ seq: 0, body: Buffer.from([7, 7]) }));
    await repo.storeChunk(chunk({ attemptId: "a2", runStartedAt: R2, encoding: "json", body: Buffer.from("{}") }));
    await repo.storeChunk(chunk({ attemptId: undefined, scormAttemptId: "s1", runStartedAt: R2 }));
    await repo.storeChunk(chunk({ questionId: "q2" }));
  });

  it("куски набора прогонов — по номеру, тела как есть, только точные пары «владелец — прогон»", async () => {
    const rows = await repo.chunksOfRuns("q1", [
      { attemptId: "a1", runStartedAt: R1 },
      { scormAttemptId: "s1", runStartedAt: R2 },
    ]);
    expect(rows.map((r) => [r.owner, r.runStartedAt, r.seq, r.final, r.truncated])).toEqual([
      [{ attemptId: "a1" }, R1, 0, false, false],
      [{ attemptId: "a1" }, R1, 2, true, true],
      [{ scormAttemptId: "s1" }, R2, 0, false, false],
    ]);
    expect([...rows[0].body]).toEqual([7, 7]);
    expect(await repo.chunksOfRuns("q1", [])).toEqual([]);
    const cross = await repo.chunksOfRuns("q1", [{ attemptId: "a1", runStartedAt: R2 }, { attemptId: "a2", runStartedAt: R1 }]);
    expect(cross).toEqual([]);
  });

  it("наличие следа по прогонам без тел: число кусков, старший номер, последний, обрезка, объём", async () => {
    const presence = await repo.presenceOfRuns("q1", [
      { attemptId: "a1", runStartedAt: R1 },
      { attemptId: "a2", runStartedAt: R2 },
      { attemptId: "a2", runStartedAt: R1 },
    ]);
    const sorted = presence.sort((p, q) => JSON.stringify(p.owner).localeCompare(JSON.stringify(q.owner)));
    expect(sorted).toEqual([
      { owner: { attemptId: "a1" }, runStartedAt: R1, chunks: 2, maxSeq: 2, final: true, truncated: true, bytes: 3 },
      { owner: { attemptId: "a2" }, runStartedAt: R2, chunks: 1, maxSeq: 0, final: false, truncated: false, bytes: 2 },
    ]);
    expect(await repo.presenceOfRuns("q1", [])).toEqual([]);
  });
});
