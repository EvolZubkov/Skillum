/**
 * @module tests/it/analytics-attempt-consumers.it.test
 * @description PRD-66 FR-51, FR-54b: every reader of the common filter keeps the same passages.
 *
 * One address, one set of passages: the overview, the registry, the slices, «Выдача», «Шкалы и
 * показатели», the answers of a question and psychometrics are asked with the same attempt rule
 * on a real database, and each must answer about the same number of passages.
 */
import { randomUUID } from "node:crypto";
import express from "express";
import session from "express-session";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  analyticsSlices, attempts, groups, questions, scales, testAssignments, tests, testSections, topics, userGroups,
  userRoles, users,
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
// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { resetPsychometricsCache } from "../../server/services/analytics/test-psychometrics";

const ADMIN = "admin";
const TEST = "test";
const TOPIC = "topic";
const at = (month: number, day: number) => new Date(Date.UTC(2026, month - 1, day, 10));

const app = express();
app.use(express.json());
app.use(session({ secret: "test", resave: false, saveUninitialized: false }));
app.use((req: any, _res, next) => { req.session.userId = ADMIN; next(); });
app.use("/api/analytics", analyticsRouter);

const get = async (path: string) => {
  const res = await request(app).get(`/api/analytics${path}`);
  expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(200);
  return res.body;
};

const insert = (table: never, values: unknown) => h.current!.db.insert(table).values(values as never);

/** A finished web passage: one question answered, one scale value stored. */
async function web(userId: string, startedAt: Date, percent: number): Promise<string> {
  const id = randomUUID();
  await insert(attempts as never, {
    id, userId, testId: TEST, testVersion: 1,
    variantJson: { sections: [{ topicId: TOPIC, questionIds: ["q1"], formId: "f1" }] },
    answersJson: { q1: percent >= 70 ? 0 : 1 },
    resultJson: {
      overallPercent: percent, overallPassed: percent >= 70, totalPossiblePoints: 10,
      scaleResults: { s: { raw: percent } },
    },
    startedAt, finishedAt: startedAt,
  });
  return id;
}

beforeAll(async () => { h.current = await createHarness(); });
afterAll(async () => { await h.current!.close(); });
beforeEach(async () => {
  resetPsychometricsCache();
  await h.current!.reset();
  for (const id of [ADMIN, "anna", "boris", "vera"]) {
    await insert(users as never, { id, email: `${id}@x.y`, passwordHash: "x", name: id });
  }
  await insert(userRoles as never, { id: randomUUID(), userId: ADMIN, role: "administrator" });
  await insert(tests as never, {
    id: TEST, title: "Тест", overallPassRuleJson: { type: "percent", value: 70 }, createdBy: ADMIN,
  });
  await insert(topics as never, { id: TOPIC, name: "Тема" });
  await insert(testSections as never, {
    id: randomUUID(), testId: TEST, topicId: TOPIC, drawCount: 1,
    formSetJson: { forms: [{ id: "f1", label: "A", questionIds: ["q1"] }] },
  });
  await insert(questions as never, {
    id: "q1", topicId: TOPIC, type: "single", prompt: "Вопрос",
    dataJson: { options: ["A", "B"] }, correctJson: { correctIndex: 0 },
  });
  await insert(scales as never, { testId: TEST, key: "s", label: "Шкала", type: "number" });
  await insert(groups as never, { id: "g1", name: "Розница" });
  for (const userId of ["anna", "boris", "vera"]) {
    await insert(userGroups as never, { id: randomUUID(), userId, groupId: "g1" });
  }

  // anna: failed, passed, failed; boris: passed, failed; vera: failed.
  await web("anna", at(9, 1), 40);
  await web("anna", at(9, 20), 90);
  await web("anna", at(10, 5), 60);
  await web("boris", at(9, 2), 80);
  await web("boris", at(10, 6), 50);
  await web("vera", at(9, 3), 30);
});

/** Number of passages each reader takes under the same conditions. */
async function counts(query: string, conditions: Record<string, unknown>): Promise<Record<string, number>> {
  const suffix = query ? `?${query}` : "";
  const overview = await get(`/tests/${TEST}${suffix}`);
  const registry = await get(`/registry?testId=${TEST}${query ? `&${query}` : ""}`);
  const asked = encodeURIComponent(JSON.stringify(conditions));
  const slices = await get(`/slices?testId=${TEST}&conditions=${asked}`);
  const comparison = await get(`/slices/compare?testId=${TEST}&sliceId=adhoc&conditions=${asked}`);
  const bySource = await get(`/slices?testId=${TEST}&axis=source&conditions=${asked}`);
  const delivery = await get(`/tests/${TEST}/delivery${suffix}`);
  const scaleView = await get(`/tests/${TEST}/scales${suffix}`);
  const answers = await get(`/tests/${TEST}/questions/q1/answers${suffix}`);
  const psychometrics = await get(`/psychometrics/${TEST}${suffix}`);
  const compared = await get(`/psychometrics/${TEST}/slices?conditions=${asked}`);
  const answersCompared = await get(`/tests/${TEST}/answer-slices?conditions=${asked}`);
  return {
    overview: overview.summary.totalAttempts,
    registry: registry.total,
    slice: slices.slices[0].started,
    comparison: comparison.slices[0].total.percents.n,
    bySource: bySource.slices[0]?.started ?? 0,
    delivery: delivery.versions.reduce((sum: number, v: { attempts: number }) => sum + v.attempts, 0),
    scales: scaleView.observations,
    answers: answers.total,
    psychometrics: psychometrics.sample.respondents,
    psychometricsSlice: compared.slices[0].respondents,
    answersSlice: answersCompared.slices[0].respondents,
  };
}

describe("one attempt rule for every reader", () => {
  it.each([
    ["", {}, 6],
    ["attempts=first", { attempts: "first" }, 3],
    ["attempts=last", { attempts: "last" }, 3],
    ["attempts=best", { attempts: "best" }, 3],
    // The last attempts of all three failed; the first ones of anna and vera did.
    ["attempts=last&outcome=failed", { attempts: "last", outcomes: ["failed"] }, 3],
    ["attempts=first&outcome=failed", { attempts: "first", outcomes: ["failed"] }, 2],
    ["attempts=best&outcome=failed", { attempts: "best", outcomes: ["failed"] }, 1],
    // The last attempt of September: anna passed it, boris passed his, vera failed.
    ["attempts=last&to=2026-09-30&outcome=passed",
      { attempts: "last", to: "2026-09-30", outcomes: ["passed"] }, 2],
  ])("%s", async (query, conditions, expected) => {
    const found = await counts(query as string, conditions as Record<string, unknown>);
    expect(found).toEqual(Object.fromEntries(Object.keys(found).map(key => [key, expected])));
  });
});

describe("breakdown by an axis with an attempt rule", () => {
  const breakdown = async (axis: string, conditions: Record<string, unknown>) => {
    const body = await get(`/slices?testId=${TEST}&axis=${axis}&conditions=${encodeURIComponent(JSON.stringify(conditions))}`);
    return Object.fromEntries(body.slices.map((s: { name: string; started: number }) => [s.name, s.started]));
  };

  it("numbers the attempts over all the passages of a participant", async () => {
    expect(await breakdown("attempt", { attempts: "last" }))
      .toEqual({ "Первая попытка": 3, "Вторая попытка": 2, "Третья и далее": 1 });
    // A failed second attempt stays the second one.
    expect(await breakdown("attempt", { outcomes: ["failed"] }))
      .toEqual({ "Первая попытка": 2, "Вторая попытка": 1, "Третья и далее": 1 });
  });

  it("a row first applies its own condition: the number equals the registry behind it", async () => {
    const rows = await breakdown("period", { attempts: "last" });
    const september = await get(`/registry?testId=${TEST}&attempts=last&from=2026-09-01&to=2026-09-30`);

    expect(rows).toEqual({ "сентябрь 2026": 3, "октябрь 2026": 2 });
    expect(september.total).toBe(rows["сентябрь 2026"]);
  });

  it("opens a row by topics over the same passages as the row itself", async () => {
    const asked = encodeURIComponent(JSON.stringify({ attempts: "last" }));
    const body = await get(`/slices/topics?testId=${TEST}&axis=attempt&key=2&conditions=${asked}`);
    expect(body.topics[0].inSample).toBe(2);
  });

  it("«Назначено» does not depend on the rule", async () => {
    await insert(testAssignments as never, { id: randomUUID(), testId: TEST, groupId: "g1", assignedBy: ADMIN });
    await insert(analyticsSlices as never, {
      name: "Последняя", kind: "slice", testId: TEST, conditionsJson: { attempts: "last" }, createdBy: ADMIN,
    });
    const body = await get(`/slices?testId=${TEST}&withWhole=1`);
    const byName = Object.fromEntries(body.slices.map((s: { name: string }) => [s.name, s]));

    expect(byName["Последняя"]).toMatchObject({ started: 3, assigned: 3 });
    expect(byName["Тест целиком"]).toMatchObject({ started: 6, assigned: 3 });
  });
});
