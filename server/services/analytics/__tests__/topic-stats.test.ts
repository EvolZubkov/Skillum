/**
 * @module server/services/analytics/__tests__/topic-stats
 * @description PRD-56 FR-14, FR-14a: разрезы теста по темам и подтемам.
 *
 * Главное, что здесь проверяется, — что колонки считают РАЗНОЕ и каждая названа своей единицей.
 * «Достигли порога» и «Прохождений» — о ПРОХОЖДЕНИЯХ с результатом темы; «Доля верных ответов» — об
 * ОТВЕТАХ. В теме из четырёх вопросов с порогом «три из четырёх» все могут отвечать верно на два:
 * доля верных 50 %, тему не прошёл никто. Смешать их значит выдать трудность материала за
 * сдаваемость. Откуда берётся результат темы у прохождения, проверяет `topic-results`.
 *
 * Колонки «вердикт» у темы нет и не будет: порог судит ОДНУ попытку, у среднего исхода нет
 * (решение владельца 2026-09-13).
 */

import { describe, expect, it } from "vitest";

import { summariseSpread } from "@shared/analytics/spread";

import type { PassageTopicResult, PassageTopics } from "../topic-results";
import { summariseTopics, type TopicAnswerFact } from "../topic-stats";

function fact(over: Partial<TopicAnswerFact> = {}): TopicAnswerFact {
  return { attemptId: "a1", topicId: "t1", subtopics: [], result: "correct", ...over };
}

/** Результат темы t1 у одного прохождения. */
function passage(
  percent: number | null,
  passed: boolean | null,
  subtopics: Record<string, [number | null, boolean | null]> = {},
): PassageTopics {
  const result = (p: number | null, v: boolean | null) => ({ earned: p ?? 0, possible: p === null ? 0 : 100, percent: p, passed: v });
  return new Map<string, PassageTopicResult>([["t1", {
    ...result(percent, passed),
    topicName: null,
    thresholdPercent: passed === null ? null : 75,
    subtopics: new Map(Object.entries(subtopics).map(([name, [p, v]]) => [name, result(p, v)])),
  }]]);
}

const percentRule = (value: number) => ({ type: "percent" as const, value });

/** Свести с порогом темы 75 %, если не сказано иное. */
const summarise = (
  facts: TopicAnswerFact[],
  results: PassageTopics[],
  rule: { type: "percent" | "count"; value: number } | null = percentRule(75),
) => summariseTopics({
  facts,
  results,
  rules: new Map([["t1", rule]]),
  topicNameOf: id => (id === "t1" ? "Право и комплаенс" : undefined),
});

describe("summariseTopics", () => {
  it("считает долю верных по ответам, а взятие порога — по прохождениям", () => {
    const facts = ["a1", "a2"].flatMap(attemptId => [
      fact({ attemptId }), fact({ attemptId }),
      fact({ attemptId, result: "incorrect" }), fact({ attemptId, result: "incorrect" }),
    ]);
    const [topic] = summarise(facts, [passage(50, false), passage(50, false)]);

    expect(topic).toMatchObject({
      topicId: "t1", topicName: "Право и комплаенс", correctShare: 50, passedShare: 0, inSample: 2, answeredIn: 2,
    });
  });

  it("доля прошедших — от прохождений с исходом темы", () => {
    const [topic] = summarise([fact()], [passage(100, true), passage(50, false)]);
    expect(topic.passedShare).toBe(50);
  });

  it("прохождение без оцениваемых вопросов темы в выборку не входит", () => {
    const [topic] = summarise([fact(), fact({ attemptId: "a2", result: "neutral" })], [passage(100, true), passage(null, null)]);
    expect(topic).toMatchObject({ passedShare: 100, inSample: 1, answeredIn: 2 });
  });

  it("без порога темы доли прошедших нет, а выборка есть", () => {
    // «Не проверять отдельно» — законная настройка. Ноль читался бы как «никто не справился».
    const [topic] = summarise([fact()], [passage(100, null)], null);
    expect(topic).toMatchObject({ passedShare: null, threshold: null, inSample: 1 });
  });

  it("порог показан тот, по которому судили, а не нынешний", () => {
    const [topic] = summarise([fact()], [passage(80, true)], percentRule(60));
    expect(topic).toMatchObject({
      threshold: { min: 75, max: 75 }, thresholdPoints: { min: 75, max: 75 },
    });
  });

  it("разные пороги прохождений дают диапазон", () => {
    const other = new Map([["t1", { ...passage(80, true).get("t1")!, thresholdPercent: 60 }]]);
    const [topic] = summarise([fact()], [passage(80, true), other]);
    expect(topic.threshold).toEqual({ min: 60, max: 75 });
  });

  it("результатов нет — порог из настроек: процентный в процентах, в баллах — в баллах", () => {
    expect(summarise([fact()], [], percentRule(60))[0])
      .toMatchObject({ threshold: { min: 60, max: 60 }, thresholdPoints: null });
    expect(summarise([fact()], [], { type: "count", value: 3 })[0])
      .toMatchObject({ threshold: null, thresholdPoints: { min: 3, max: 3 } });
  });

  it("сводит проценты и баллы прохождений, максимум называет отдельно", () => {
    const scored = (earned: number, possible: number) => new Map([["t1", {
      ...passage(earned / possible * 100, true).get("t1")!, earned, possible,
      subtopics: new Map([["Этика", { earned: earned / 2, possible: possible / 2, percent: earned / possible * 100, passed: true }]]),
    }]]);
    const [topic] = summarise([fact()], [scored(12, 16), scored(20, 20)]);

    expect(topic.percents).toEqual(summariseSpread([75, 100]));
    expect(topic.points).toEqual(summariseSpread([12, 20]));
    expect(topic.maxPoints).toEqual({ min: 16, max: 20 });
    // 75 % от 16 и от 20: в баллах порог у прохождений разный.
    expect(topic.thresholdPoints).toEqual({ min: 12, max: 15 });
    expect(topic.subtopics[0]).toMatchObject({
      percents: summariseSpread([75, 100]), points: summariseSpread([6, 10]), maxPoints: { min: 8, max: 10 },
      threshold: { min: 75, max: 75 }, thresholdPoints: { min: 6, max: 7.5 },
    });
  });

  it("темы идут в порядке разделов теста, остальные — в конце", () => {
    const rows = summariseTopics({
      facts: [fact({ topicId: "gone" }), fact({ topicId: "t2" }), fact({ topicId: "t1" })],
      results: [], rules: new Map(), topicNameOf: id => id, order: ["t1", "t2", "t3"],
    });
    expect(rows.map(row => row.topicId)).toEqual(["t1", "t2", "gone"]);
  });

  it("держит подтемы внутри темы, и порог у них — порог темы", () => {
    const [topic] = summarise(
      [
        fact({ subtopics: ["Персональные данные"] }),
        fact({ subtopics: ["Антикоррупция"] }),
        fact({ subtopics: ["Антикоррупция"], result: "incorrect" }),
      ],
      [passage(67, false, { "Антикоррупция": [50, false], "Персональные данные": [100, true] })],
    );
    const threshold = { min: 75, max: 75 };
    expect(topic.subtopics).toEqual([
      expect.objectContaining({ name: "Антикоррупция", correctShare: 50, passedShare: 0, threshold, inSample: 1, answeredIn: 1 }),
      expect.objectContaining({ name: "Персональные данные", correctShare: 100, passedShare: 100, threshold, inSample: 1, answeredIn: 1 }),
    ]);
  });

  it("подтема, которую все пропустили, не исчезает", () => {
    // Ответов на неё нет, а результат есть: ноль у каждого, кому она выдана.
    const [topic] = summarise([fact()], [passage(50, false, { "Этика": [0, false] })]);
    expect(topic.subtopics).toEqual([
      expect.objectContaining({ name: "Этика", correctShare: null, passedShare: 0, inSample: 1, answeredIn: 0 }),
    ]);
  });

  it("не считает измерительные ответы верными или неверными", () => {
    const [topic] = summarise([fact({ result: "neutral" })], [passage(null, null)], null);
    expect(topic).toMatchObject({ correctShare: null, inSample: 0, answeredIn: 1 });
  });

  it("адаптивное прохождение даёт долю верных, но не результат темы", () => {
    const [topic] = summarise([fact()], []);
    expect(topic).toMatchObject({ correctShare: 100, passedShare: null, inSample: 0, answeredIn: 1 });
  });

  it("раздел вне справочника тем называется так, как назван в результате", () => {
    // Пункт-сценарий судится как раздел, а темой не является; удалённой темы в справочнике нет.
    const [row] = summariseTopics({
      facts: [], rules: new Map(), topicNameOf: () => undefined,
      results: [new Map([["scenario:1", { ...passage(50, false).get("t1")!, topicName: "Оформление заявки" }]])],
    });
    expect(row.topicName).toBe("Оформление заявки");
  });

  it("ничего не выдумывает на пустой выборке", () => {
    expect(summariseTopics({ facts: [], results: [], rules: new Map(), topicNameOf: () => undefined })).toEqual([]);
  });
});
