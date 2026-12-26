/**
 * @module tests/it/scorm-telemetry-scenario
 * @description PLAN_sim_public_link_telemetry.md: package telemetry written through the REAL route and the REAL DAL.
 * The route's unit tests mock the storage, so a value the database refuses (a scenario item key longer than its
 * column, a fractional total in an integer column, an absent answer in a NOT NULL one) never failed there.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import crypto from "crypto";
import express from "express";
import request from "supertest";
import { createHarness, type Harness } from "./db-harness";

const h = vi.hoisted(() => ({ current: null as Harness | null }));
vi.mock("../../server/db", () => ({
  get db() {
    if (!h.current) throw new Error("harness not initialized");
    return h.current.db;
  },
}));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import scormTelemetryRouter from "../../server/routes/scorm-telemetry";
// eslint-disable-next-line import/first
import { storage } from "../../server/storage";

const SECRET = "it-secret";
const ITEM_KEY = "scenario:3f2b8c1e-5a47-4d0e-9b61-7c2d4e8f0a13";

const app = express();
app.use(express.json());
app.use("/api", scormTelemetryRouter);

/** Send a signed telemetry request, exactly as a package does. */
function send(endpoint: "start" | "answer" | "finish", data: Record<string, unknown>) {
  const timestamp = String(Date.now());
  const signature = crypto.createHmac("sha256", SECRET)
    .update(`pkg1:sess1:${timestamp}:${JSON.stringify(data)}`).digest("hex");
  return request(app).post(`/api/scorm-telemetry/${endpoint}`)
    .send({ packageId: "pkg1", sessionId: "sess1", signature, timestamp, data });
}

const answer = (extra: Record<string, unknown> = {}) => ({
  attemptNumber: 1,
  questionId: "q1",
  questionPrompt: "Сценарий",
  questionType: "single",
  topicId: "topic1",
  topicName: "Тема",
  userAnswer: 0,
  correctAnswer: { correctIndex: 0 },
  isCorrect: true,
  points: 1,
  maxPoints: 1,
  ...extra,
});

const rows = async <T>(sql: string) => (await h.current!.client.query<T>(sql)).rows;

beforeAll(async () => {
  h.current = await createHarness();
});

afterAll(async () => {
  await h.current?.close();
  h.current = null;
});

beforeEach(async () => {
  await h.current!.reset();
  await h.current!.client.exec(
    `INSERT INTO tests (id, title, overall_pass_rule_json) VALUES ('t1', 'Тест', '{}');`,
  );
  await storage.createScormPackage({
    id: "pkg1", testId: "t1", testTitle: "Тест", testMode: "standard", secretKey: SECRET,
    apiBaseUrl: "http://localhost", isActive: true, createdBy: "u1", exportedAt: new Date(),
  } as unknown as Parameters<typeof storage.createScormPackage>[0]);
  expect((await send("start", { attemptNumber: 1 })).status).toBe(200);
});

describe("telemetry of a scenario passage on the real schema", () => {
  it("stores an answer keyed by the scenario item", async () => {
    const res = await send("answer", answer({ topicId: ITEM_KEY, questionType: "simulation" }));
    expect(res.status).toBe(200);
    expect(await rows("SELECT topic_id FROM scorm_answers")).toEqual([{ topic_id: ITEM_KEY }]);
  });

  it("finishes a passage with a fractional score, unrounded", async () => {
    const res = await send("finish", {
      attemptNumber: 1, percent: 75, passed: true, earnedPoints: 0.75, possiblePoints: 1,
      totalQuestions: 1, correctAnswers: 0,
    });
    expect(res.status).toBe(200);
    const [row] = await rows<Record<string, unknown>>(
      "SELECT finished_at, total_points, max_points, result_percent FROM scorm_attempts",
    );
    expect(row).toMatchObject({ total_points: 0.75, max_points: 1, result_percent: 75 });
    expect(row.finished_at).not.toBeNull();
  });

  it.each([
    [69.6, 69.6],
    [100 / 3, 100 / 3],
    [100, 100],
    ["86.4", 86.4],
    [undefined, 0],
    ["abc", 0],
  ])("stores the percent %s of a passage as %s", async (percent, stored) => {
    expect((await send("finish", { attemptNumber: 1, percent, passed: false })).status).toBe(200);
    expect(await rows("SELECT result_percent FROM scorm_attempts")).toEqual([{ result_percent: stored }]);
  });

  it("stores a correct answer as correct", async () => {
    expect((await send("answer", answer())).status).toBe(200);
    expect(await rows("SELECT result, is_correct FROM scorm_answers")).toEqual([{ result: "correct", is_correct: true }]);
  });

  it("stores a skipped question as JSON null, incorrect", async () => {
    const res = await send("answer", answer({ userAnswer: undefined, isCorrect: false, points: 0 }));
    expect(res.status).toBe(200);
    expect(await rows("SELECT user_answer_json::text AS a, result FROM scorm_answers"))
      .toEqual([{ a: "null", result: "incorrect" }]);
  });

  it("a finished passage reaches the question statistics with its fractional points", async () => {
    await send("answer", answer({
      topicId: ITEM_KEY, questionType: "simulation", userAnswer: { outcome: "success", judged: true },
      correctAnswer: null, isCorrect: false, points: 0.75,
    }));
    expect(await storage.selectAnswersForTest("t1")).toEqual([]);
    await send("finish", { attemptNumber: 1, percent: 75, passed: true, earnedPoints: 0.75, possiblePoints: 1 });
    expect(await storage.selectAnswersForTest("t1")).toEqual([
      expect.objectContaining({ questionId: "q1", result: "incorrect", points: 0.75, maxPoints: 1, origin: "telemetry" }),
    ]);
  });
});
