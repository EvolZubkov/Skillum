/**
 * @module server/services/analytics/__tests__/topic-results
 * @description Результат темы и подтемы на ОДНОМ прохождении: один и тот же у веба, телеметрии и
 * импорта, с пропусками в знаменателе и только у прохождений, у которых он вообще бывает.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { storageMock } = vi.hoisted(() => ({
  storageMock: {
    selectDeliveredQuestionIds: vi.fn(),
    getQuestionsByIds: vi.fn(),
    getSnapshot: vi.fn(),
  },
}));

vi.mock("../../../storage", () => ({ storage: storageMock }));

import type { AnswerFact } from "../answers";
import type { Observation } from "../observations";
import type { TestAnswerFacts } from "../test-answer-facts";
import { loadTopicResults } from "../topic-results";

const question = (id: string, tags: string[] = [], topicId = "A") => ({
  id, topicId, tags, type: "single", prompt: id, dataJson: { options: ["да", "нет"] }, correctJson: { correctIndex: 0 },
});

/** Четыре вопроса темы A по баллу; q1 входит сразу в две подтемы. */
const QUESTIONS = [
  question("q1", ["Право", "Этика"]), question("q2", ["Право"]),
  question("q3", ["Этика"]), question("q4", ["Этика"]),
];
const DELIVERED = QUESTIONS.map(q => q.id);

function observation(id: string, over: Partial<Observation> = {}): Observation {
  return {
    id, source: "import", testId: "t", outcome: "passed", adaptive: false, snapshotId: null, forms: {},
    ...over,
  } as Observation;
}

const fact = (attemptId: string, questionId: string, result: AnswerFact["result"]): AnswerFact => ({
  attemptId, questionId, result, source: "import", latencyMs: null,
  earnedPoints: null, possiblePoints: null, answer: 0,
});

/** Три верных из четырёх выданных; q4 остался без ответа. */
const threeOfFour = (id: string) => ["q1", "q2", "q3"].map(q => fact(id, q, "correct"));

function answers(facts: AnswerFact[], over: Partial<TestAnswerFacts> = {}) {
  const data = {
    facts,
    questionById: new Map(QUESTIONS.map(q => [q.id, q])),
    topicRuleOf: () => ({ type: "percent", value: 70 }),
    sectionOf: (q: { topicId: string }) => q.topicId,
    pointsOf: () => 1,
    subtopicGate: false,
    ...over,
  } as unknown as TestAnswerFacts;
  return new Map([["t", { data, facts }]]);
}

/** Сохранённый результат веб-попытки с теми же ответами. */
const WEB_RESULT = {
  topicResults: [{
    topicId: "A", earnedPoints: 3, possiblePoints: 4, passed: true,
    resolvedPassRule: { type: "percent", value: 70 },
  }],
  questionOutcomes: DELIVERED.map(id => ({
    questionId: id, result: id === "q4" ? "incorrect" : "correct", earned: id === "q4" ? 0 : 1, possible: 1,
  })),
};

const snapshot = (quickAdvance: boolean) => ({
  contentJson: { test: { quickAdvance }, questionsByTopic: { A: QUESTIONS } },
});

beforeEach(() => {
  vi.clearAllMocks();
  storageMock.selectDeliveredQuestionIds.mockImplementation(async (ids: string[]) =>
    new Map(ids.map(id => [id, DELIVERED])));
  storageMock.getQuestionsByIds.mockResolvedValue([]);
  storageMock.getSnapshot.mockResolvedValue(snapshot(false));
});

describe("loadTopicResults", () => {
  it("одинаковые ответы дают один результат темы у веба, телеметрии и импорта", async () => {
    const runs = [
      observation("web", { source: "web" }),
      observation("tel", { source: "telemetry", snapshotId: "s1" }),
      observation("imp"),
    ];
    const of = await loadTopicResults(
      runs,
      new Map([["web", { resultJson: WEB_RESULT, variantJson: null }]]),
      answers([...threeOfFour("tel"), ...threeOfFour("imp")]),
    );

    const [web, tel, imp] = runs.map(run => of(run)?.get("A"));
    // Выдано 4, верно 3, цена 1: 75 %, а не 100 % от отвеченного.
    expect(web).toMatchObject({ earned: 3, possible: 4, percent: 75, passed: true });
    expect(tel).toEqual(web);
    expect(imp).toEqual(web);
  });

  it("порог — тот, по которому веб-попытку судили, а не нынешний", async () => {
    const run = observation("web", { source: "web" });
    const of = await loadTopicResults(
      [run],
      new Map([["web", { resultJson: WEB_RESULT }]]),
      answers([], { topicRuleOf: () => ({ type: "percent", value: 90 }) }),
    );
    expect(of(run)!.get("A")!.thresholdPercent).toBe(70);
  });

  it("сценарий LMS-прохождения судят по порогу своего пункта и под его ключом, как у веба", async () => {
    const run = observation("tel", { source: "telemetry" });
    storageMock.selectDeliveredQuestionIds.mockResolvedValue(new Map());
    const of = await loadTopicResults([run], new Map(), answers([fact("tel", "q1", "correct")], {
      sectionOf: () => "scenario:s1",
      topicRuleOf: (topicId: string) => (topicId === "scenario:s1" ? { type: "percent", value: 70 } : null),
    }));
    expect([...of(run)!.keys()]).toEqual(["scenario:s1"]);
    expect(of(run)!.get("scenario:s1")).toMatchObject({ percent: 100, passed: true, thresholdPercent: 70 });
  });

  it("вопрос с двумя подтемами входит в обе, порог подтемы — порог темы", async () => {
    const run = observation("imp");
    const of = await loadTopicResults([run], new Map(), answers(threeOfFour("imp")));
    const subtopics = of(run)!.get("A")!.subtopics;

    expect(subtopics.get("Право")).toEqual({ earned: 2, possible: 2, percent: 100, passed: true });
    const ethics = subtopics.get("Этика")!;
    expect(ethics).toMatchObject({ earned: 2, possible: 3, passed: false });
    expect(ethics.percent).toBeCloseTo(66.67, 1);
  });

  it("порог в баллах подтема берёт долей от темы, а не абсолютом", async () => {
    // Два балла из четырёх возможных — это 50 %: у подтемы из двух вопросов абсолют «2» значил
    // бы требование отвечать без единой ошибки.
    const run = observation("imp");
    const of = await loadTopicResults(
      [run], new Map(),
      answers([fact("imp", "q1", "correct"), fact("imp", "q2", "incorrect")], {
        topicRuleOf: () => ({ type: "count", value: 2 }),
      }),
    );
    expect(of(run)!.get("A")).toMatchObject({ passed: false, thresholdPercent: 50 });
    expect(of(run)!.get("A")!.subtopics.get("Право")!.passed).toBe(true);
  });

  it("учёт подтем в зачёте темы действует и на прохождение LMS", async () => {
    const run = observation("imp");
    const of = await loadTopicResults([run], new Map(), answers(threeOfFour("imp"), { subtopicGate: true }));
    expect(of(run)!.get("A")).toMatchObject({ percent: 75, passed: false });
  });

  it("незавершённое и адаптивное прохождение результата темы не имеют", async () => {
    const runs = [observation("a", { outcome: "incomplete" }), observation("b", { adaptive: true })];
    const of = await loadTopicResults(runs, new Map(), answers([...threeOfFour("a"), ...threeOfFour("b")]));
    expect(runs.map(run => of(run))).toEqual([null, null]);
  });

  it("тема без оцениваемых вопросов остаётся без процента и без исхода", async () => {
    const run = observation("imp");
    const of = await loadTopicResults(
      [run], new Map(), answers([fact("imp", "q1", "neutral")], { pointsOf: () => null }),
    );
    expect(of(run)!.get("A")).toMatchObject({ percent: null, passed: null });
  });

  it("телеметрии с быстрым переходом и без версии пропуск нулём не приписывается", async () => {
    // Старый пакет с быстрым переходом не присылал строк даже по отвеченному.
    storageMock.getSnapshot.mockResolvedValue(snapshot(true));
    const runs = [
      observation("fast", { source: "telemetry", snapshotId: "s1" }),
      observation("old", { source: "telemetry" }),
    ];
    const of = await loadTopicResults(runs, new Map(), answers([...threeOfFour("fast"), ...threeOfFour("old")]));
    expect(runs.map(run => of(run)!.get("A")!.percent)).toEqual([100, 100]);
  });

  it("веб-попытка без сохранённых исходов берёт подтемы из ответов и выдачи", async () => {
    const run = observation("web", { source: "web" });
    const of = await loadTopicResults(
      [run],
      new Map([["web", {
        resultJson: { topicResults: WEB_RESULT.topicResults },
        variantJson: { sections: [{ topicId: "A", questionIds: DELIVERED }] },
      }]]),
      answers(threeOfFour("web")),
    );
    expect(of(run)!.get("A")).toMatchObject({ percent: 75, passed: true });
    expect(of(run)!.get("A")!.subtopics.get("Этика")).toMatchObject({ earned: 2, possible: 3 });
  });

  it("тема веб-попытки без исхода не судит и свои подтемы", async () => {
    // Попытка завершена до появления порога: участник исхода темы не видел, и нынешний порог
    // не должен задним числом «проваливать» её подтемы.
    const run = observation("web", { source: "web" });
    const of = await loadTopicResults(
      [run],
      new Map([["web", { resultJson: { ...WEB_RESULT, topicResults: [{ topicId: "A", earnedPoints: 3, possiblePoints: 4, passed: null }] } }]]),
      answers([]),
    );
    expect(of(run)!.get("A")).toMatchObject({ thresholdPercent: null });
    expect(of(run)!.get("A")!.subtopics.get("Этика")).toMatchObject({ possible: 3, passed: null });
  });

  it("выданный вопрос, на который никто не ответил, дочитывается из банка", async () => {
    const run = observation("imp");
    const known = answers(threeOfFour("imp"));
    known.get("t")!.data.questionById.delete("q4");
    storageMock.getQuestionsByIds.mockResolvedValue([QUESTIONS[3]]);
    const of = await loadTopicResults([run], new Map(), known);
    expect(storageMock.getQuestionsByIds).toHaveBeenCalledWith(["q4"]);
    expect(of(run)!.get("A")!.percent).toBe(75);
  });
});
