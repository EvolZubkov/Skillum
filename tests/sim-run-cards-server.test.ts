/**
 * @module tests/sim-run-cards-server
 * @description Step П4в (П4в-4): the web server gathers the cards of the sub-block «Практические задания» for an
 * attempt — the delivered scenario questions in the order of delivery, their stored graded answers and the
 * scoring resolved in the test — and builds each with the shared `simRunCard`, the very function the package runs.
 */
import { describe, it, expect } from "vitest";
import { bakeOptimum, gradeSimRun } from "@shared/sim/grade";
import { resolveSimScoring } from "@shared/sim/scoring";
import { simRunCard } from "@shared/sim/run-card";
import { simRunCardsForAttempt } from "../server/services/sim/run-cards";
import type { TestDataSource } from "../server/services/test-snapshot";
import { playRun, REFERENCE_SCENARIO } from "./helpers/sim-runs";

const S = REFERENCE_SCENARIO;
const SIM = { id: "q-sim", topicId: "t1", type: "simulation", prompt: "Задание", dataJson: { scenario: S }, contentHash: "h" };
const OTHER = { id: "q-1", topicId: "t1", type: "single", prompt: "Вопрос", dataJson: {}, contentHash: "h1" };

function source(simScoringJson: unknown): TestDataSource {
  return {
    getQuestionsByIds: async (ids: string[]) => [SIM, OTHER].filter((q) => ids.includes(q.id)),
    getTest: async () => ({ id: "t", defaultQuestionPoints: null, simScoringJson }),
    getTestSections: async () => [],
    getTestQuestionScoring: async () => [],
  } as unknown as TestDataSource;
}

describe("карточки прогонов попытки на вебе", () => {
  it("одна карточка на выданный сценарий — та же, что строит общий `simRunCard`", async () => {
    const scoring = resolveSimScoring({ model: "axes" }, null, S.settings);
    const answer = gradeSimRun(S, playRun("success"), scoring, bakeOptimum(S));
    const cards = await simRunCardsForAttempt(source({ model: "axes" }), {
      testId: "t",
      variantJson: { sections: [{ questionIds: ["q-1", "q-sim"] }] },
      answersJson: { "q-sim": answer, "q-1": 0 },
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]).toEqual(simRunCard({ scenario: S, answer, scoring, optimum: bakeOptimum(S), fallbackTitle: "Задание" }));
    expect(cards[0].rows[0]).toMatchObject({ label: "Маршрут" });
  });

  it("невыполненное задание — карточка «Не выполнено»; без сценариев — пусто", async () => {
    const pending = await simRunCardsForAttempt(source(null), {
      testId: "t", variantJson: { sections: [{ questionIds: ["q-sim"] }] }, answersJson: {},
    });
    expect(pending[0]).toMatchObject({ statusLabel: "Не выполнено" });
    const none = await simRunCardsForAttempt(source(null), {
      testId: "t", variantJson: { sections: [{ questionIds: ["q-1"] }] }, answersJson: {},
    });
    expect(none).toEqual([]);
  });
});
