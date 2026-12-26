/**
 * @module server/services/analytics/slice-topics
 * @description PRD-56 FR-06, FR-06e, FR-07: результаты по темам ВНУТРИ среза.
 *
 * Отвечает на «в какой теме провал у этих людей». Один сбор ответов теста обслуживает сколько
 * угодно срезов: факты собираются по тесту целиком и режутся принадлежностью прохождения срезу.
 * Второго разбора ответов в продукте быть не должно — иначе «верно» стало бы считаться в двух
 * местах по-своему, и список срезов начал бы спорить с их разворотом (FR-25).
 *
 * Тема судится средним РЕЗУЛЬТАТОМ прохождений — тем же числом, что на «Обзоре» и в сравнении
 * срезов (решение владельца 2026-12-11). Прежняя доля верных ответов называла слабейшей одну тему,
 * а таблица тем рядом показывала худшей другую.
 *
 * Модуль намеренно ничего не сравнивает: сравнение срезов — отдельный режим вкладки
 * ({@link module:server/services/analytics/slice-compare}).
 */

import { storage } from "../../storage";

import type { Observation } from "./observations";
import { loadTestAnswerFacts } from "./test-answer-facts";
import { loadTopicResults, type PassageTopics } from "./topic-results";
import { summariseTopics, type TopicStatsRow } from "./topic-stats";

/** Тема среза в том виде, в каком её показывают экраны срезов. */
export interface SliceTopicRow {
  topicId: string;
  topicName: string;
  /** Средний результат темы в процентах; `null` — результата нет ни у одного прохождения. */
  meanPercent: number | null;
  /** Сколько прохождений среза имеют результат темы — то же число, что на «Обзоре» теста. */
  inSample: number;
}

/** Готовый сбор: темы любого подмножества прохождений считаются без новых запросов. */
export interface SliceTopicsReader {
  /** Полные сводки тем — для сравнения срезов. */
  statsOf(observationIds: ReadonlySet<string>): TopicStatsRow[];
  /** Средний результат и объём — для списка срезов. */
  topicsOf(observationIds: ReadonlySet<string>): SliceTopicRow[];
}

/**
 * Слабейшая тема среза — та, где средний результат ниже всех.
 *
 * Темы с выборкой меньше порога наблюдений в расчёт НЕ берутся: тема, попавшая в три
 * прохождения, регулярно даёт ноль процентов и заняла бы первое место во всех срезах разом,
 * увести внимание с настоящего провала (то же правило, что у долей среза, FR-06d).
 *
 * @param topics темы одного среза
 * @param minObservations порог наблюдений инстанса (`analytics.minObservations`)
 * @returns тема с наименьшим средним результатом либо `null`, когда говорить не о чем
 */
export function weakestTopic(
  topics: readonly SliceTopicRow[],
  minObservations: number,
): SliceTopicRow | null {
  const eligible = topics.filter(
    topic => topic.meanPercent !== null && topic.inSample >= minObservations,
  );
  if (eligible.length === 0) return null;
  return eligible.reduce((worst, topic) =>
    (topic.meanPercent as number) < (worst.meanPercent as number) ? topic : worst);
}

/**
 * Собрать ответы теста один раз и отдать читателя, который режет их по срезам.
 *
 * @param testId тест — рамка расчёта: темы считаются внутри одного теста
 * @param observations все прохождения рамки (не одного среза): из них берутся веб-попытки,
 *   ответы прохождений из LMS дочитываются по тесту
 * @param order темы в порядке разделов теста
 */
export async function readSliceTopics(
  testId: string,
  observations: readonly Observation[],
  order: readonly string[] = [],
): Promise<SliceTopicsReader> {
  const webIds = new Set(observations.filter(o => o.source === "web").map(o => o.id));
  const attempts = webIds.size
    // PRD-70 FR-01: the frame test by query; ids filter in memory (a list of thousands of ids
    // would hit the bind-parameter limit).
    ? (await storage.getAttemptsByTests([testId])).filter(attempt => webIds.has(attempt.id))
    : [];

  const data = await loadTestAnswerFacts(testId, attempts);
  const { facts, questionById, topicNameById, topicRules } = data;
  const resultsOf = await loadTopicResults(
    observations,
    new Map(attempts.map(attempt => [attempt.id, attempt])),
    new Map([[testId, { data, facts }]]),
  );

  const statsOf = (observationIds: ReadonlySet<string>): TopicStatsRow[] => summariseTopics({
    facts: facts.filter(fact => observationIds.has(fact.attemptId)).flatMap(fact => {
      const question = questionById.get(fact.questionId);
      if (!question) return [];
      return [{
        attemptId: fact.attemptId,
        topicId: data.sectionOf(question),
        subtopics: question.tags ?? [],
        result: fact.result,
      }];
    }),
    results: observations
      .filter(o => observationIds.has(o.id))
      .map(resultsOf)
      .filter((topics): topics is PassageTopics => topics !== null),
    rules: topicRules,
    order,
    topicNameOf: topicId => topicNameById.get(topicId),
  });

  return {
    statsOf,
    topicsOf: observationIds => statsOf(observationIds).map(({ topicId, topicName, percents, inSample }) =>
      ({ topicId, topicName, meanPercent: percents?.mean ?? null, inSample })),
  };
}
