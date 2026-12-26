/**
 * @module tests/routes.analytics-sim-run
 * @description Step П6, task 6 (П6-9): the replay of one run reads the run by its key among the answers of this test
 * to this question — its summary as the «Прогоны» list shows it, the protocol, the scenario at the version of the
 * passage and the stored trace. A key of another test, a malformed key and a run nobody stored are refused.
 */
import { gzipSync } from "node:zlib";
import express from "express";
import session from "express-session";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SimResult } from "@shared/sim/contract";
import { ChunkBuilder } from "@shared/sim/trace-codec";
import { observationsDouble } from "./helpers/observations-double";
import { exampleE1 } from "./helpers/sim-example";
import { fillCard, saveAndConfirm, startRun, toCardByButton } from "./helpers/sim-drive";
import { parseSimTraceRunKey, simTraceRunKey } from "../server/storage/sim-trace-keys";

const { storageMock } = vi.hoisted(() => ({
  storageMock: {
    getUser: vi.fn(),
    getUserRoles: vi.fn().mockResolvedValue(["administrator"]),
    getTest: vi.fn(),
    getTests: vi.fn().mockResolvedValue([]),
    getTopics: vi.fn().mockResolvedValue([{ id: "t1", name: "Тема" }]),
    getTestSections: vi.fn().mockResolvedValue([]),
    getTestQuestionScoring: vi.fn().mockResolvedValue([]),
    getQuestionsByIds: vi.fn(),
    getAllAttempts: vi.fn(),
    async getAttemptsByTests(ids: string[]) {
      return ((await this.getAllAttempts()) ?? []).filter((a: { testId: string }) => ids.includes(a.testId));
    },
    getAttempt: vi.fn(),
    getScormAttempt: vi.fn(),
    getSnapshot: vi.fn().mockResolvedValue(undefined),
    getAllScormAttempts: vi.fn().mockResolvedValue([]),
    getScormPackages: vi.fn().mockResolvedValue([]),
    selectObservations: vi.fn(),
    selectAnswersForTest: vi.fn().mockResolvedValue([]),
    selectOrgSpellings: vi.fn().mockResolvedValue({ organization: [], unit: [], position: [] }),
    getTestIdsByOwner: vi.fn().mockResolvedValue([]),
    getUserTestGrants: vi.fn().mockResolvedValue([]),
    getTestGrantForUser: vi.fn().mockResolvedValue(undefined),
    getSimTracePresence: vi.fn().mockResolvedValue([]),
    getSimTraceChunks: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../server/storage", () => ({ storage: storageMock }));
vi.mock("../server/db", () => ({ db: {} }));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import questionAnswersRouter from "../server/routes/analytics/question-answers";

const scenario = exampleE1();

function finaleRun(): SimResult {
  const { run, clock } = startRun(scenario);
  toCardByButton(run);
  clock.advance(500);
  fillCard(run);
  saveAndConfirm(run);
  return run.result();
}

const RESULT = finaleRun();
const KEY = simTraceRunKey({ attemptId: "web-1", runStartedAt: RESULT.startedAt });

const TEST = { id: "test1", title: "Регистрация", mode: "standard", createdBy: "author1", simTraceRetentionDays: 365 };
const QUESTION = { id: "q1", topicId: "t1", type: "simulation", prompt: "Зарегистрируйте письмо", dataJson: { scenario }, correctJson: {}, difficulty: null };

const ATTEMPT = {
  id: "web-1", testId: "test1", userId: "u1", snapshotId: null,
  variantJson: { sections: [{ topicId: "t1", questionIds: ["q1"] }] },
  answersJson: { q1: RESULT },
  resultJson: { overallPercent: 100, questionOutcomes: [{ questionId: "q1", result: "correct" }] },
  startedAt: new Date("2026-12-20T10:00:00Z"),
  finishedAt: new Date("2026-12-20T10:10:00Z"),
};

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: "test", resave: false, saveUninitialized: false }));
  app.use((req: any, _res: any, next: any) => {
    req.session.userId = "a1";
    next();
  });
  app.use("/api/analytics", questionAnswersRouter);
  return app;
}

const replay = (key: string, test = "test1") =>
  request(makeApp()).get(`/api/analytics/tests/${test}/questions/q1/simulation/runs/${encodeURIComponent(key)}`);

beforeEach(() => {
  vi.clearAllMocks();
  storageMock.selectObservations.mockImplementation(observationsDouble(storageMock as never));
  storageMock.getUserRoles.mockResolvedValue(["administrator"]);
  storageMock.getUser.mockResolvedValue({ id: "u1", name: "Морозова Анна" });
  storageMock.getTest.mockImplementation(async (id: string) => (id === "test1" ? TEST : { ...TEST, id }));
  storageMock.getQuestionsByIds.mockResolvedValue([QUESTION]);
  storageMock.getAllAttempts.mockResolvedValue([ATTEMPT]);
  storageMock.getAttempt.mockResolvedValue(ATTEMPT);
  storageMock.getSnapshot.mockResolvedValue(undefined);
  storageMock.getSimTracePresence.mockResolvedValue([]);
  storageMock.getSimTraceChunks.mockResolvedValue([]);
});

describe("ключ прогона", () => {
  it("время прогона со своими двоеточиями читается целиком; чужое — не ключ", () => {
    expect(parseSimTraceRunKey(KEY)).toEqual({ attemptId: "web-1", runStartedAt: RESULT.startedAt });
    expect(parseSimTraceRunKey("s:sc-1:2026-12-20T10:00:00.000Z")).toEqual({ scormAttemptId: "sc-1", runStartedAt: "2026-12-20T10:00:00.000Z" });
    expect(parseSimTraceRunKey("x:1:2026-12-20T10:00:00.000Z")).toBeNull();
    expect(parseSimTraceRunKey("a::2026-12-20T10:00:00.000Z")).toBeNull();
    expect(parseSimTraceRunKey("a:1:вчера")).toBeNull();
    expect(parseSimTraceRunKey("a:1")).toBeNull();
  });
});

describe("GET .../simulation/runs/:runKey — воспроизведение прогона", () => {
  it("без следа: сводка как в списке, протокол и сценарий; след — null, воспроизведение по протоколу", async () => {
    const res = await replay(KEY);
    expect(res.status).toBe(200);
    expect(res.body.title).toBe("Зарегистрируйте письмо");
    expect(res.body.run).toMatchObject({ key: KEY, attemptId: "web-1", who: "Морозова Анна", outcome: "success", trace: "missing", replay: "protocol" });
    expect(res.body.answer.events).toHaveLength(RESULT.events.length);
    expect(res.body.scenario.variants[0].id).toBe(scenario.variants[0].id);
    expect(res.body.trace).toBeNull();
  });

  it("со следом: след прочитан и отдан", async () => {
    const b = new ChunkBuilder(RESULT.startedAt, 0);
    b.add({ t: 10, kind: "click", x: 5, y: 5 });
    const body = gzipSync(Buffer.from(JSON.stringify(b.build(true, false)), "utf8"));
    storageMock.getSimTracePresence.mockResolvedValue([
      { owner: { attemptId: "web-1" }, runStartedAt: RESULT.startedAt, chunks: 1, maxSeq: 0, final: true, truncated: false, bytes: 100 },
    ]);
    storageMock.getSimTraceChunks.mockResolvedValue([
      { owner: { attemptId: "web-1" }, runStartedAt: RESULT.startedAt, seq: 0, final: true, truncated: false, encoding: "gzip", body },
    ]);
    const res = await replay(KEY);
    expect(res.status).toBe(200);
    expect(res.body.run).toMatchObject({ trace: "recorded", replay: "trace" });
    expect(res.body.trace.events).toEqual([expect.objectContaining({ t: 10, kind: "click", x: 5, y: 5 })]);
  });

  it("сценарий — в версии прохождения: из снимка, к которому приколота попытка", async () => {
    const played = exampleE1();
    played.variants[0].title = "Версия прохождения";
    storageMock.getAttempt.mockResolvedValue({ ...ATTEMPT, snapshotId: "snap-1" });
    storageMock.getSnapshot.mockResolvedValue({
      id: "snap-1",
      contentJson: { test: TEST, sections: [], scenarios: [], topics: [], questionsByTopic: { t1: [{ ...QUESTION, dataJson: { scenario: played } }] } },
    });
    const res = await replay(KEY);
    expect(res.status).toBe(200);
    expect(res.body.scenario.variants[0].title).toBe("Версия прохождения");
  });

  it("неверный ключ, чужой прогон и прогон другого теста — не найдены", async () => {
    expect((await replay("мусор")).status).toBe(404);
    expect((await replay(simTraceRunKey({ attemptId: "web-1", runStartedAt: "2020-01-01T00:00:00.000Z" }))).status).toBe(404);
    expect((await replay(KEY, "test2")).status).toBe(404);
  });
});
