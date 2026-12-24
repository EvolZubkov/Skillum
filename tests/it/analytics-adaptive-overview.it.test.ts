/**
 * @module tests/it/analytics-adaptive-overview.it.test
 * @description PRD-56 FR-13 - FR-14b: an adaptive test passed both on the web and in an LMS.
 *
 * The result of an adaptive passage is a level, not a percent. A package does not report the mode
 * of a passage, so the mode of the test stands in for it: before that the LMS half of the passages
 * alone made the average, the histogram and the topic table of the overview.
 */
import { randomUUID } from "node:crypto";
import express from "express";
import session from "express-session";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  attempts, questions, scormAnswers, scormAttempts, tests, testSections, topics, userRoles, users,
} from "@shared/schema";
import { createHarness, type Harness } from "./db-harness";

const h = vi.hoisted(() => ({ current: null as Harness | null }));
vi.mock("../../server/db", () => ({
  get db() {
    if (!h.current) throw new Error("harness not initialized");
    return h.current.db;
  },
}));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import analyticsRouter from "../../server/routes/analytics";

const ADMIN = "admin";
const TEST = "test";
const TOPIC = "topic";
const DAY = new Date(Date.UTC(2026, 8, 1, 10));

const app = express();
app.use(express.json());
app.use(session({ secret: "test", resave: false, saveUninitialized: false }));
app.use((req: any, _res, next) => { req.session.userId = ADMIN; next(); });
app.use("/api/analytics", analyticsRouter);

const insert = (table: never, values: unknown) => h.current!.db.insert(table).values(values as never);

/** The overview of the test. */
async function overview() {
  const res = await request(app).get(`/api/analytics/tests/${TEST}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

/** The comparison of the whole test with a period that holds none of its passages. */
async function compared() {
  const conditions = encodeURIComponent(JSON.stringify({ from: "2027-01-01" }));
  const res = await request(app)
    .get(`/api/analytics/slices/compare?testId=${TEST}&sliceId=whole&sliceId=adhoc&conditions=${conditions}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

/** A test of the given mode with one web passage (passed) and two LMS ones (passed, failed). */
async function seed(mode: "standard" | "adaptive"): Promise<void> {
  await insert(tests as never, {
    id: TEST, title: "Тест", mode, overallPassRuleJson: { type: "percent", value: 70 }, createdBy: ADMIN,
  });
  await insert(topics as never, { id: TOPIC, name: "Тема" });
  await insert(testSections as never, {
    id: randomUUID(), testId: TEST, topicId: TOPIC, drawCount: 1,
    topicPassRuleJson: { type: "percent", value: 70 },
  });
  await insert(questions as never, {
    id: "q1", topicId: TOPIC, type: "single", prompt: "Вопрос",
    dataJson: { options: ["A", "B"] }, correctJson: { correctIndex: 0 },
  });
  await insert(attempts as never, {
    id: randomUUID(), userId: ADMIN, testId: TEST, testVersion: 1,
    variantJson: { sections: [{ topicId: TOPIC, questionIds: ["q1"] }] },
    answersJson: { q1: 0 },
    resultJson: { ...(mode === "adaptive" ? { mode } : {}), overallPercent: 100, overallPassed: true, totalPossiblePoints: 1 },
    startedAt: DAY, finishedAt: DAY,
  });
  for (const [origin, passed] of [["telemetry", true], ["import", false]] as const) {
    const id = randomUUID();
    await insert(scormAttempts as never, {
      id, testId: TEST, origin, participantKey: origin, startedAt: DAY, finishedAt: DAY, lastActivityAt: DAY,
      resultPercent: passed ? 100 : 0, resultPassed: passed, totalPoints: passed ? 1 : 0, maxPoints: 1,
      deliveredQuestionIds: ["q1"],
    });
    await insert(scormAnswers as never, {
      id: randomUUID(), attemptId: id, questionId: "q1", questionType: "single", questionPrompt: "Вопрос",
      topicId: TOPIC, topicName: "Тема", userAnswerJson: passed ? 0 : 1, correctAnswerJson: 0,
      isCorrect: passed, result: passed ? "correct" : "incorrect", points: passed ? 1 : 0, maxPoints: 1,
      answeredAt: DAY,
    });
  }
}

beforeAll(async () => { h.current = await createHarness(); });
afterAll(async () => { await h.current!.close(); });
beforeEach(async () => {
  await h.current!.reset();
  await insert(users as never, { id: ADMIN, email: "admin@x.y", passwordHash: "x", name: ADMIN });
  await insert(userRoles as never, { id: randomUUID(), userId: ADMIN, role: "administrator" });
});

describe("overview of a test passed on the web and in an LMS", () => {
  it("an adaptive test has no percent and no topic results, its verdicts count from every source", async () => {
    await seed("adaptive");
    const body = await overview();

    expect(body.summary).toMatchObject({ totalAttempts: 3, completedAttempts: 3, avgPercent: null });
    expect(body.summary.passRate).toBeCloseTo(200 / 3, 5);
    expect(body.scoreDistribution.every((bucket: { count: number }) => bucket.count === 0)).toBe(true);
    expect(body.topicStats.map((topic: { inSample: number }) => topic.inSample)).toEqual([0]);
    expect(body.passTrend).toMatchObject([{ attempts: 3, judged: 3, passed: 2 }]);
  });

  it("the same passages of a standard test have them all", async () => {
    await seed("standard");
    const body = await overview();

    expect(body.summary.avgPercent).toBeCloseTo(200 / 3, 5);
    expect(body.scoreDistribution.reduce((sum: number, b: { count: number }) => sum + b.count, 0)).toBe(3);
    expect(body.topicStats.map((topic: { inSample: number }) => topic.inSample)).toEqual([3]);
  });
});

describe("comparison of slices (FR-07)", () => {
  it("counts web and LMS passages together and repeats the numbers of the overview", async () => {
    await seed("standard");
    const [{ topicStats: [topic], summary }, body] = [await overview(), await compared()];
    const [whole, empty] = body.slices;

    expect(body).toMatchObject({ adaptive: false, passCriterion: true, threshold: 70 });
    expect(body.rows).toEqual([{ topicId: TOPIC, topicName: "Тема", threshold: 70, subtopics: [] }]);
    expect(whole).toMatchObject({ participants: 3, passedParticipants: 2 });
    expect(whole.total.percents).toMatchObject({ n: 3, mean: summary.avgPercent });
    expect(whole.topics[0]).toMatchObject({ percents: topic.percents, points: topic.points });
    expect(empty).toMatchObject({ participants: 0, passedParticipants: null, total: { percents: null } });
  });

  it("an adaptive test is compared by its verdicts alone", async () => {
    await seed("adaptive");
    const body = await compared();

    expect(body.adaptive).toBe(true);
    expect(body.slices[0]).toMatchObject({ participants: 3, passedParticipants: 2, total: { percents: null } });
    expect(body.slices[0].topics[0].percents).toBeNull();
  });
});
