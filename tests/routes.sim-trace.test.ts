/**
 * @module tests/routes.sim-trace
 * @description Steps П2 and П5 (PLAN_sim_trace.md, tasks 4 and 5): the intake of chunks of a scenario run's full
 * trace — the web route `POST /api/attempts/:attemptId/sim-trace` and the telemetry event
 * `POST /api/scorm-telemetry/sim-trace`. Who may write, what is a chunk, a repeat, the caps.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import session from "express-session";
import crypto from "crypto";

const { storageMock } = vi.hoisted(() => ({
  storageMock: {
    getUser: vi.fn(),
    getUserRoles: vi.fn().mockResolvedValue(["learner"]),
    getAttempt: vi.fn(),
    getQuestion: vi.fn(),
    getSimTraceRunBytes: vi.fn(),
    storeSimTraceChunk: vi.fn(),
    getScormPackage: vi.fn(),
    getScormAttemptBySession: vi.fn(),
  },
}));

vi.mock("../server/storage", () => ({ storage: storageMock }));
vi.mock("../server/db", () => ({ db: {} }));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import simTraceRouter, { SIM_TRACE_AFTER_FINISH_MS } from "../server/routes/sim-trace";
// eslint-disable-next-line import/first -- must import AFTER vi.mock
import scormTelemetryRouter from "../server/routes/scorm-telemetry";
// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { SIM_TRACE_CHUNK_MAX_BYTES, SIM_TRACE_RUN_MAX_BYTES } from "../server/services/sim-trace-intake";

const learner = {
  id: "learner1", email: "l@test.com", name: "Learner", role: "learner",
  status: "active", mustChangePassword: false, gdprConsent: true,
  passwordHash: "x", emailHash: "x", createdAt: new Date(), lastLoginAt: null, createdBy: null,
};

const attempt = {
  id: "atmp1", userId: "learner1", testId: "test1", snapshotId: null,
  variantJson: { sections: [{ topicId: "t1", questionIds: ["sim1", "q2"] }] },
  startedAt: new Date(), finishedAt: null as Date | null,
};

const chunk = (extra: Record<string, unknown> = {}) => ({
  questionId: "sim1",
  run: "2026-12-25T10:00:00.000Z",
  seq: 0,
  final: false,
  truncated: false,
  enc: "gzip",
  body: Buffer.from("gzip bytes").toString("base64"),
  ...extra,
});

function makeApp() {
  const app = express();
  app.use(express.json({ limit: "50mb" }));
  app.use(session({ secret: "test", resave: false, saveUninitialized: false }));
  app.use((req: any, _res: any, next: any) => {
    if (req.headers["x-test-user"]) req.session.userId = req.headers["x-test-user"];
    next();
  });
  app.use("/api", simTraceRouter);
  app.use("/api", scormTelemetryRouter);
  return app;
}

let attemptSeq = 0;
const web = (body: object, attemptId = "atmp1") =>
  request(makeApp()).post(`/api/attempts/${attemptId}/sim-trace`).set("x-test-user", "learner1").send(body);

beforeEach(() => {
  vi.clearAllMocks();
  attemptSeq += 1;
  storageMock.getUser.mockResolvedValue(learner);
  storageMock.getUserRoles.mockResolvedValue(["learner"]);
  // A fresh attempt id per test keeps the in-memory rate limit of one test away from the next.
  storageMock.getAttempt.mockImplementation(async (id: string) => ({ ...attempt, id }));
  storageMock.getQuestion.mockResolvedValue({ id: "sim1", type: "simulation" });
  storageMock.getSimTraceRunBytes.mockResolvedValue(0);
  storageMock.storeSimTraceChunk.mockResolvedValue("stored");
});

describe("маршрут веба", () => {
  it("кладёт кусок попытки: тело base64 становится байтами", async () => {
    const res = await web(chunk(), `a${attemptSeq}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ stored: true });
    const stored = storageMock.storeSimTraceChunk.mock.calls[0][0];
    expect(stored).toMatchObject({ testId: "test1", attemptId: `a${attemptSeq}`, questionId: "sim1", runStartedAt: chunk().run, seq: 0, encoding: "gzip" });
    expect(stored.body.toString()).toBe("gzip bytes");
    expect(stored.scormAttemptId).toBeUndefined();
  });

  it("повтор куска — 200 без второй строки", async () => {
    storageMock.storeSimTraceChunk.mockResolvedValue("duplicate");
    const res = await web(chunk(), `a${attemptSeq}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ stored: false });
  });

  it("чужая попытка — 403, вопрос не из выдачи — 422, не сценарий — 422", async () => {
    storageMock.getAttempt.mockResolvedValueOnce({ ...attempt, id: `a${attemptSeq}`, userId: "other" });
    expect((await web(chunk(), `a${attemptSeq}`)).status).toBe(403);
    expect((await web(chunk({ questionId: "zzz" }), `a${attemptSeq}`)).status).toBe(422);
    storageMock.getQuestion.mockResolvedValueOnce({ id: "q2", type: "single" });
    expect((await web(chunk({ questionId: "q2" }), `a${attemptSeq}`)).status).toBe(422);
    expect(storageMock.storeSimTraceChunk).not.toHaveBeenCalled();
  });

  it("после finish — ещё 15 минут, потом 409", async () => {
    storageMock.getAttempt.mockResolvedValueOnce({ ...attempt, id: `a${attemptSeq}`, finishedAt: new Date(Date.now() - 60_000) });
    expect((await web(chunk(), `a${attemptSeq}`)).status).toBe(200);
    storageMock.getAttempt.mockResolvedValueOnce({ ...attempt, id: `a${attemptSeq}`, finishedAt: new Date(Date.now() - SIM_TRACE_AFTER_FINISH_MS - 1000) });
    expect((await web(chunk(), `a${attemptSeq}`)).status).toBe(409);
  });

  it("не кусок — 400; кусок сверх предела — 413; прогон сверх предела — 413", async () => {
    expect((await web(chunk({ seq: -1 }), `a${attemptSeq}`)).status).toBe(400);
    expect((await web(chunk({ enc: "zip" }), `a${attemptSeq}`)).status).toBe(400);
    expect((await web(chunk({ body: "не base64!" }), `a${attemptSeq}`)).status).toBe(400);
    expect((await web(chunk({ enc: "json", body: "x".repeat(SIM_TRACE_CHUNK_MAX_BYTES + 1) }), `a${attemptSeq}`)).status).toBe(413);
    storageMock.getSimTraceRunBytes.mockResolvedValueOnce(SIM_TRACE_RUN_MAX_BYTES);
    expect((await web(chunk(), `a${attemptSeq}`)).status).toBe(413);
    expect(storageMock.storeSimTraceChunk).not.toHaveBeenCalled();
  });

  it("JSON без сжатия хранится как текст", async () => {
    await web(chunk({ enc: "json", body: '{"v":1}' }), `a${attemptSeq}`);
    const stored = storageMock.storeSimTraceChunk.mock.calls[0][0];
    expect(stored.encoding).toBe("json");
    expect(stored.body.toString("utf8")).toBe('{"v":1}');
  });
});

describe("событие телеметрии", () => {
  const secretKey = "test-secret-key";
  const sign = (ts: string, data: unknown) =>
    crypto.createHmac("sha256", secretKey).update(`pkg1:sess1:${ts}:${JSON.stringify(data || {})}`).digest("hex");
  const send = (data: Record<string, unknown>, signature?: string) => {
    const ts = String(Date.now());
    return request(makeApp()).post("/api/scorm-telemetry/sim-trace").send({
      packageId: "pkg1", sessionId: "sess1", timestamp: ts, data, signature: signature ?? sign(ts, data),
    });
  };

  beforeEach(() => {
    storageMock.getScormPackage.mockResolvedValue({ id: "pkg1", testId: "test1", secretKey, isActive: true });
    storageMock.getScormAttemptBySession.mockResolvedValue({ id: "satmp1", testId: "test1" });
  });

  it("кладёт кусок прохождения", async () => {
    const res = await send({ ...chunk(), attemptNumber: 1 });
    expect(res.status).toBe(200);
    expect(storageMock.getScormAttemptBySession).toHaveBeenCalledWith("pkg1", "sess1", 1);
    expect(storageMock.storeSimTraceChunk.mock.calls[0][0]).toMatchObject({ testId: "test1", scormAttemptId: "satmp1", questionId: "sim1" });
  });

  it("неверная подпись — 401, нет прохождения — 404, не кусок — 400", async () => {
    expect((await send(chunk(), "00".repeat(32))).status).toBe(401);
    storageMock.getScormAttemptBySession.mockResolvedValueOnce(undefined);
    expect((await send(chunk())).status).toBe(404);
    expect((await send(chunk({ run: "" }))).status).toBe(400);
    expect(storageMock.storeSimTraceChunk).not.toHaveBeenCalled();
  });
});
