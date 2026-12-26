/**
 * @module server/services/analytics/attempt-topics
 * @description Результат ОДНОГО прохождения по каждой теме — баллы, процент и итог «пройдена /
 * не пройдена» — и по подтемам. Здесь чистый счёт; какие прохождения и из каких данных его
 * получают, решает `topic-results`.
 *
 * Источники отвечают на этот вопрос по-разному:
 *
 * - веб-попытка хранит итог по темам в своём результате (`topicResults`) — ровно то, что участник
 *   видел в отчёте, поэтому он берётся как есть ({@link webAttemptTopics});
 * - прохождение LMS (телеметрия и импорт выгрузки) итога по темам не хранит: пакет сообщает его
 *   LMS целями (`cmi.objectives`), а в выгрузку отчёта они не попадают. Итог восстанавливается из
 *   ответов ({@link lmsAttemptTopics}) по цене задания в тесте и порогу темы — тем же
 *   `checkPassRule`, которым судит пакет и веб.
 *
 * Баллы LMS-ответа приводятся к цене задания в тесте: импорт пишет в `points` долю цены (0..1),
 * телеметрия — баллы пакета, а итог темы обязан быть в одних единицах с её порогом.
 */

import { thresholdPercentOf } from "@shared/breakdown/gate";
import { reachesThreshold } from "@shared/numeric/tolerance";
import { checkPassRule, type ResolvedRule } from "@shared/scoring/pass-rule";

import type { AnswerFact } from "./answers";

/** Итог прохождения по одной теме. */
export interface AttemptTopicResult {
  /** Набранные баллы. */
  earned: number;
  /** Достижимые баллы. */
  possible: number;
  /** Доля набранных от достижимых, %; `null` — оценивать в теме было нечего. */
  percent: number | null;
  /** Итог по порогу темы; `null` — порога нет или оценивать было нечего. */
  passed: boolean | null;
}

/** Тема в сохранённом результате веб-попытки — поля, которые читает книга. */
interface StoredTopicResult {
  topicId?: string;
  topicName?: string | null;
  earnedPoints?: number | null;
  possiblePoints?: number | null;
  passed?: boolean | null;
  resolvedPassRule?: ResolvedRule | null;
}

/** Накопитель темы до свёртки в итог. */
interface TopicAccumulator {
  earned: number;
  possible: number;
  /** Итоги разделов темы; тема бывает в тесте дважды только у старых данных. */
  verdicts: Array<boolean | null>;
}

/** Процент набранного или `null`, когда достижимых баллов нет. */
function percentOf(earned: number, possible: number): number | null {
  return possible > 0 ? (earned / possible) * 100 : null;
}

/**
 * Итог по темам веб-попытки — из её сохранённого результата.
 *
 * Тема, встреченная в результате дважды, складывается: баллы суммируются, итог «пройдена» —
 * только если пройдены все её части, у которых итог вообще вынесен.
 *
 * @param resultJson сохранённый результат попытки (`attempts.result_json`)
 * @returns итог по идентификатору темы; пустая карта, когда результата нет
 */
export function webAttemptTopics(resultJson: unknown): Map<string, AttemptTopicResult> {
  const topics = (resultJson as { topicResults?: StoredTopicResult[] } | null | undefined)?.topicResults;
  const acc = new Map<string, TopicAccumulator>();
  for (const topic of Array.isArray(topics) ? topics : []) {
    if (!topic?.topicId) continue;
    const entry = acc.get(topic.topicId) ?? { earned: 0, possible: 0, verdicts: [] };
    entry.earned += Number(topic.earnedPoints) || 0;
    entry.possible += Number(topic.possiblePoints) || 0;
    entry.verdicts.push(typeof topic.passed === "boolean" ? topic.passed : null);
    acc.set(topic.topicId, entry);
  }

  const out = new Map<string, AttemptTopicResult>();
  for (const [topicId, entry] of acc) {
    const percent = percentOf(entry.earned, entry.possible);
    const judged = entry.verdicts.filter((v): v is boolean => v !== null);
    out.set(topicId, {
      earned: entry.earned,
      possible: entry.possible,
      percent,
      passed: percent === null || judged.length === 0 ? null : judged.every(Boolean),
    });
  }
  return out;
}

/**
 * Пороги тем, по которым веб-попытку СУДИЛИ: они хранятся вместе с результатом.
 *
 * @param resultJson сохранённый результат попытки
 * @returns порог по идентификатору темы; темы старых попыток, где порог не сохранён, не попадают
 */
export function webTopicRules(resultJson: unknown): Map<string, ResolvedRule | null> {
  const topics = (resultJson as { topicResults?: StoredTopicResult[] } | null | undefined)?.topicResults;
  const out = new Map<string, ResolvedRule | null>();
  for (const topic of Array.isArray(topics) ? topics : []) {
    if (topic?.topicId && topic.resolvedPassRule !== undefined) out.set(topic.topicId, topic.resolvedPassRule);
  }
  return out;
}

/**
 * Названия разделов, под которыми участник видел их в результате.
 *
 * @param resultJson сохранённый результат попытки
 * @returns название по идентификатору темы
 */
export function webTopicNames(resultJson: unknown): Map<string, string> {
  const topics = (resultJson as { topicResults?: StoredTopicResult[] } | null | undefined)?.topicResults;
  return new Map((Array.isArray(topics) ? topics : []).flatMap(topic =>
    (topic?.topicId && topic.topicName ? [[topic.topicId, topic.topicName] as const] : [])));
}

/** Одно задание прохождения в баллах теста. */
export interface QuestionLine {
  questionId: string;
  earned: number;
  /** Достижимые баллы; ноль — задание не оценивается. */
  possible: number;
}

/**
 * Задания веб-попытки из сохранённых исходов: они перечисляют весь выданный состав, с пропусками.
 *
 * @param resultJson сохранённый результат попытки
 * @returns задания или `null`, когда исходов в результате нет (попытки до PRD-57)
 */
export function webQuestionLines(resultJson: unknown): QuestionLine[] | null {
  const outcomes = (resultJson as {
    questionOutcomes?: Array<{ questionId?: string; earned?: number | null; possible?: number | null }>;
  } | null | undefined)?.questionOutcomes;
  if (!Array.isArray(outcomes) || outcomes.length === 0) return null;
  return outcomes.flatMap(outcome => (outcome?.questionId
    ? [{
      questionId: outcome.questionId,
      earned: Number(outcome.earned) || 0,
      possible: Number(outcome.possible) || 0,
    }]
    : []));
}

/** Что нужно, чтобы разложить прохождение по заданиям. */
export interface QuestionLineInput {
  /** Ответы ЭТОГО прохождения. */
  facts: readonly AnswerFact[];
  /**
   * Выданный состав прохождения; `null` — не известен. Выданное, но не отвеченное оцениваемое
   * задание в ответы не попадает, а достижимые баллы темы — несёт.
   */
  delivered: readonly string[] | null;
  /** Цена задания в тесте; `null` — задание не оценивается (измерительное) или неизвестно. */
  priceOf: (questionId: string) => number | null;
}

/** Что нужно, чтобы восстановить итог по темам прохождения LMS. */
export interface LmsTopicInput extends QuestionLineInput {
  /** Тема задания; `null` — задания нет в базе. */
  topicOf: (questionId: string) => string | null;
  /** Порог темы этого прохождения; `null` — порога нет. */
  ruleOf: (topicId: string) => ResolvedRule | null;
}

/**
 * Доля цены, которую принёс ответ LMS.
 *
 * Баллы ответа — доля от его максимума; без максимума остаётся исход «верно / неверно».
 */
function shareOf(fact: AnswerFact): number {
  if (fact.possiblePoints !== null && fact.possiblePoints > 0 && fact.earnedPoints !== null) {
    return fact.earnedPoints / fact.possiblePoints;
  }
  return fact.result === "correct" ? 1 : 0;
}

/**
 * Задания прохождения, собранные из его ответов и выданного состава.
 *
 * Измерительные ответы (`neutral`) и задания без цены в баллы не идут. Повторный ответ на то же
 * задание заменяет прежний: в теме задание стоит один раз.
 */
export function lmsQuestionLines(input: QuestionLineInput): QuestionLine[] {
  const byQuestion = new Map<string, AnswerFact>();
  for (const fact of input.facts) byQuestion.set(fact.questionId, fact);

  const lines: QuestionLine[] = [];
  for (const [questionId, fact] of byQuestion) {
    const price = (fact.result === "neutral" ? null : input.priceOf(questionId)) ?? 0;
    lines.push({ questionId, earned: shareOf(fact) * price, possible: price });
  }
  for (const questionId of new Set(input.delivered ?? [])) {
    if (byQuestion.has(questionId)) continue;
    lines.push({ questionId, earned: 0, possible: input.priceOf(questionId) ?? 0 });
  }
  return lines;
}

/**
 * Итог по темам, свёрнутый из заданий.
 *
 * @returns итог по идентификатору темы; тема без единого оцениваемого задания — с `percent: null`
 */
export function topicResultsOfLines(
  lines: readonly QuestionLine[],
  topicOf: (questionId: string) => string | null,
  ruleOf: (topicId: string) => ResolvedRule | null,
): Map<string, AttemptTopicResult> {
  const out = new Map<string, AttemptTopicResult>();
  for (const [topicId, { earned, possible }] of sumBy(lines, id => {
    const topicId = topicOf(id);
    return topicId ? [topicId] : [];
  })) {
    const percent = percentOf(earned, possible);
    const rule = ruleOf(topicId);
    out.set(topicId, {
      earned,
      possible,
      percent,
      passed: percent === null || rule === null ? null : checkPassRule(rule, percent, earned),
    });
  }
  return out;
}

/**
 * Итог по подтемам ОДНОЙ темы.
 *
 * Своего порога у подтемы нет — её судит порог темы (PRD-50 §16). Порог в баллах переводится в
 * долю достижимого по теме (`thresholdPercentOf`), тем же правилом, что в отчёте участника.
 *
 * @param lines задания этой темы
 * @param tagsOf подтемы задания; задание с двумя подтемами входит в обе
 * @param rule порог темы; `null` — порога нет
 * @param topicPossible достижимые баллы темы
 */
export function subtopicResults(
  lines: readonly QuestionLine[],
  tagsOf: (questionId: string) => readonly string[],
  rule: ResolvedRule | null,
  topicPossible: number,
): Map<string, AttemptTopicResult> {
  const threshold = thresholdPercentOf(rule, topicPossible);
  const out = new Map<string, AttemptTopicResult>();
  for (const [name, { earned, possible }] of sumBy(lines, tagsOf)) {
    const percent = percentOf(earned, possible);
    out.set(name, {
      earned,
      possible,
      percent,
      passed: percent === null || threshold === null ? null : reachesThreshold(percent, threshold),
    });
  }
  return out;
}

/** Сложить баллы заданий по ключам; повтор ключа у одного задания не удваивает его. */
function sumBy(
  lines: readonly QuestionLine[],
  keysOf: (questionId: string) => readonly string[],
): Map<string, { earned: number; possible: number }> {
  const acc = new Map<string, { earned: number; possible: number }>();
  for (const line of lines) {
    for (const key of new Set(keysOf(line.questionId))) {
      if (!key) continue;
      const entry = acc.get(key) ?? { earned: 0, possible: 0 };
      entry.earned += line.earned;
      entry.possible += line.possible;
      acc.set(key, entry);
    }
  }
  return acc;
}

/**
 * Итог по темам прохождения LMS — из его ответов.
 *
 * @param input ответы, выдача и справочники теста
 * @returns итог по идентификатору темы
 */
export function lmsAttemptTopics(input: LmsTopicInput): Map<string, AttemptTopicResult> {
  return topicResultsOfLines(lmsQuestionLines(input), input.topicOf, input.ruleOf);
}
