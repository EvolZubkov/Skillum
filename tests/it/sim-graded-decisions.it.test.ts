/**
 * @module tests/it/sim-graded-decisions.it.test
 * @description Step П4б (PLAN_sim_test_decides.md, П4б-15): the two reads the learner's test list
 * answers «does this test grade anything» with, on a real database.
 *
 * - `getGradingTraitsByTopics` reads whether a scenario has a goal — the number of its goal checks,
 *   not the stored `kind` (П4б-3) — and returns it in the shape `isMeasurementOnly` reads;
 * - `getSimGradedOverrides` reads the tests' decisions «оценивать ли сценарий»: the default of a
 *   test and the overrides of its questions, only where `graded` is set.
 */
import { randomUUID } from "node:crypto";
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
import { questions, testQuestionScoring, tests, topics } from "@shared/schema";
// eslint-disable-next-line import/first
import { isMeasurementOnly } from "@shared/questions/question-type";
// eslint-disable-next-line import/first
import { DatabaseStorage } from "../../server/storage";

let storage: DatabaseStorage;

beforeAll(async () => {
  h.current = await createHarness();
  storage = new DatabaseStorage();
});
afterAll(async () => {
  await h.current!.close();
});
beforeEach(async () => {
  await h.current!.reset();
});

/** A bare test row with the given scenario defaults. */
async function seedTest(simScoringJson: unknown): Promise<string> {
  const id = randomUUID();
  await h.current!.db.insert(tests).values({
    id, title: "Тест", overallPassRuleJson: { type: "percent", value: 70 }, simScoringJson,
  } as never);
  return id;
}

/** A scenario question of the topic with the given content. */
async function seedScenario(topicId: string, dataJson: unknown): Promise<string> {
  const id = randomUUID();
  await h.current!.db.insert(questions).values({
    id, topicId, type: "simulation", prompt: "Сценарий", dataJson, correctJson: {},
  } as never);
  return id;
}

describe("признаки оценки для списка тестов участника", () => {
  it("цель сценария читается по числу проверок, сохранённый вид — нет", async () => {
    const topicId = randomUUID();
    await h.current!.db.insert(topics).values({ id: topicId, name: "СЭД" } as never);
    const withGoal = await seedScenario(topicId, { scenario: { kind: "research", goal: { checks: [{ when: {} }, { when: {} }] } } });
    const noGoal = await seedScenario(topicId, { scenario: { kind: "control" } });
    const brokenChecks = await seedScenario(topicId, { scenario: { goal: { checks: "не список" } } });
    const noScenario = await seedScenario(topicId, {});

    const traits = new Map((await storage.getGradingTraitsByTopics([topicId])).map((t) => [t.id, t]));
    expect(isMeasurementOnly(traits.get(withGoal)!)).toBe(false);
    expect(isMeasurementOnly(traits.get(noGoal)!)).toBe(true);
    expect(isMeasurementOnly(traits.get(brokenChecks)!)).toBe(true);
    // A question without a scenario reads as graded, as before step П4.
    expect(isMeasurementOnly(traits.get(noScenario)!)).toBe(false);
  });

  it("решения тестов: умолчание и переопределения вопросов, только где `graded` задан", async () => {
    const topicId = randomUUID();
    await h.current!.db.insert(topics).values({ id: topicId, name: "СЭД" } as never);
    const q1 = await seedScenario(topicId, { scenario: { goal: { checks: [{ when: {} }] } } });
    const q2 = await seedScenario(topicId, { scenario: { goal: { checks: [{ when: {} }] } } });
    const simulated = await seedTest({ graded: false, model: "axes" });
    const silent = await seedTest({ model: "penalties" });
    const db = h.current!.db;
    await db.insert(testQuestionScoring).values([
      { testId: simulated, questionId: q1, scoringJson: { kind: "simulation", graded: true } },
      { testId: simulated, questionId: q2, scoringJson: { kind: "simulation", penalties: { miss: 0.1 } } },
      { testId: silent, questionId: q2, scoringJson: { kind: "simulation", graded: false } },
    ] as never);

    const rows = await storage.getSimGradedOverrides([simulated, silent]);
    expect(rows.sort((a, b) => `${a.testId}${a.questionId}`.localeCompare(`${b.testId}${b.questionId}`))).toEqual(
      [
        { testId: simulated, questionId: null, graded: false },
        { testId: simulated, questionId: q1, graded: true },
        { testId: silent, questionId: q2, graded: false },
      ].sort((a, b) => `${a.testId}${a.questionId}`.localeCompare(`${b.testId}${b.questionId}`)),
    );
    expect(await storage.getSimGradedOverrides([])).toEqual([]);
  });
});
