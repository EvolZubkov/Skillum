/**
 * @module server/services/analytics/topic-stats
 * @description PRD-56 FR-14, FR-14a: разрезы теста по темам и подтемам.
 *
 * Две доли, которые нельзя путать. «Достигли порога» — доля ПРОХОЖДЕНИЙ, где участник взял порог
 * темы: тот же исход «Пройдено / Не пройдено», что видит участник, посчитанный поштучно. «Доля
 * верных ответов» — доля ОТВЕТОВ, мера трудности материала. В теме из четырёх вопросов с порогом
 * «три из четырёх» все могут отвечать верно на два: доля верных 50 %, тему не прошёл никто.
 *
 * Результат темы у прохождения здесь НЕ считается — он приходит готовым из `topic-results`, где
 * пропуск стоит ноль, а цена задания и порог взяты из теста. Собственный счёт по баллам ответов
 * однажды уже разошёлся с отчётом участника: выгрузка LMS баллов за вопрос не несёт, и её
 * прохождения молча выпадали из доли, оставаясь в «В выборке».
 *
 * Колонки «вердикт» у темы нет: порог судит одну попытку, у среднего исхода нет, и третьего
 * состояния («на грани») в модели не существует.
 */

import { summariseSpread, type Spread } from "@shared/analytics/spread";
import type { ResolvedRule } from "@shared/scoring/pass-rule";

import type { AttemptTopicResult } from "./attempt-topics";
import type { PassageTopics } from "./topic-results";

/** Один ответ, отнесённый к теме и подтемам. */
export interface TopicAnswerFact {
  /** Прохождение, которому принадлежит ответ. */
  attemptId: string;
  topicId: string;
  /** Подтемы (теги вопроса, PRD-11). Ответ может попасть в несколько — это правда о данных. */
  subtopics: readonly string[];
  result: "correct" | "incorrect" | "neutral";
}

/** A value that may differ from passage to passage: equal ends mean it does not. */
export interface ValueRange {
  min: number;
  max: number;
}

/** Разрез: тема или её подтема. */
export interface TopicSliceStats {
  /** Доля прохождений, взявших порог, от прохождений с исходом; `null` — исхода нет ни у одного. */
  passedShare: number | null;
  /** Доля верных среди оценённых ответов; `null` — оценивать было нечего. */
  correctShare: number | null;
  /** Distribution of the passages' results in percent; `null` — no passage has a result. */
  percents: Spread | null;
  /** The same results in points. */
  points: Spread | null;
  /** Possible points: a form or an edit of the test makes them differ between passages. */
  maxPoints: ValueRange | null;
  /**
   * The threshold the passages were judged by, in percent; with no judged passage — the one the
   * test sets now. `null` — there is none, or it is set in points and there is nothing to relate
   * them to.
   */
  threshold: ValueRange | null;
  /** The same threshold in points; `null` — as above, for a threshold set in percent. */
  thresholdPoints: ValueRange | null;
  /** Сколько ПРОХОЖДЕНИЙ имеют результат этого разреза. */
  inSample: number;
  /**
   * Сколько прохождений ответили на вопросы разреза — вес доли верных. Отличается от `inSample` у
   * адаптивных, незавершённых и измерительных прохождений: ответы есть, результата темы нет.
   */
  answeredIn: number;
}

export interface SubtopicStatsRow extends TopicSliceStats {
  name: string;
}

export interface TopicStatsRow extends TopicSliceStats {
  topicId: string;
  topicName: string;
  subtopics: SubtopicStatsRow[];
}

/** Что сводится в разрезы. */
export interface TopicStatsInput {
  /** Ответы прохождений выборки обоих источников. */
  facts: readonly TopicAnswerFact[];
  /** Результаты тем прохождений выборки (`loadTopicResults`); без результата — не передаётся. */
  results: Iterable<PassageTopics>;
  /**
   * Порог темы по её идентификатору; отсутствие ключа значит «порога нет». Подтема наследует
   * порог своей темы (PRD-50 §16): своего у неё не бывает.
   */
  rules: ReadonlyMap<string, ResolvedRule | null>;
  /**
   * Topics in the order of the test's sections; the rest (a deleted topic, a scenario item) go
   * last, in the order they were met.
   */
  order?: readonly string[];
  /**
   * Название темы из справочника. Раздела, которого там нет (пункт-сценарий, удалённая тема),
   * не знает — его называет сам результат прохождения.
   */
  topicNameOf: (topicId: string) => string | undefined;
}

/** Накопитель одного разреза. */
interface Bucket {
  answeredIn: Set<string>;
  graded: number;
  correct: number;
  inSample: number;
  judged: number;
  passed: number;
  percents: number[];
  earned: number[];
  possible: number[];
  thresholds: number[];
  thresholdPoints: number[];
}

function emptyBucket(): Bucket {
  return {
    answeredIn: new Set(), graded: 0, correct: 0, inSample: 0, judged: 0, passed: 0,
    percents: [], earned: [], possible: [], thresholds: [], thresholdPoints: [],
  };
}

/** The lowest and the highest of the values; `null` — there are none. */
function rangeOf(values: readonly number[]): ValueRange | null {
  if (values.length === 0) return null;
  return values.reduce<ValueRange>(
    (range, value) => ({ min: Math.min(range.min, value), max: Math.max(range.max, value) }),
    { min: values[0], max: values[0] },
  );
}

/** Учесть ответ в разрезе. */
function addAnswer(bucket: Bucket, fact: TopicAnswerFact): void {
  bucket.answeredIn.add(fact.attemptId);
  // Измерительный ответ не идёт ни в числитель, ни в знаменатель доли верных: эталона у него
  // нет вовсе (PRD-26 FR-08), и «ноль верных» было бы про него ложью.
  if (fact.result === "neutral") return;
  bucket.graded += 1;
  if (fact.result === "correct") bucket.correct += 1;
}

/** Учесть результат прохождения; без процента оценивать было нечего, и в счёт он не идёт. */
function addResult(bucket: Bucket, result: AttemptTopicResult, thresholdPercent: number | null): void {
  if (result.percent === null) return;
  bucket.inSample += 1;
  bucket.percents.push(result.percent);
  bucket.earned.push(result.earned);
  bucket.possible.push(result.possible);
  if (result.passed === null) return;
  bucket.judged += 1;
  if (thresholdPercent !== null) {
    bucket.thresholds.push(thresholdPercent);
    bucket.thresholdPoints.push((thresholdPercent * result.possible) / 100);
  }
  if (result.passed) bucket.passed += 1;
}

/** The threshold of a slice: of the judged passages, and without them — of the test's settings. */
function thresholdsOf(
  bucket: Bucket,
  rule: ResolvedRule | null,
): Pick<TopicSliceStats, "threshold" | "thresholdPoints"> {
  if (bucket.thresholds.length > 0) {
    return { threshold: rangeOf(bucket.thresholds), thresholdPoints: rangeOf(bucket.thresholdPoints) };
  }
  // Passages with a result and no verdict were NOT judged: today's threshold is not theirs.
  if (!rule || bucket.inSample > 0) return { threshold: null, thresholdPoints: null };
  const own = { min: rule.value, max: rule.value };
  return rule.type === "percent"
    ? { threshold: own, thresholdPoints: null }
    : { threshold: null, thresholdPoints: own };
}

/** Свести накопленное в показатели разреза. */
function summarise(bucket: Bucket, rule: ResolvedRule | null): TopicSliceStats {
  return {
    passedShare: bucket.judged > 0 ? (bucket.passed / bucket.judged) * 100 : null,
    correctShare: bucket.graded > 0 ? (bucket.correct / bucket.graded) * 100 : null,
    percents: summariseSpread(bucket.percents),
    points: summariseSpread(bucket.earned),
    maxPoints: rangeOf(bucket.possible),
    ...thresholdsOf(bucket, rule),
    inSample: bucket.inSample,
    answeredIn: bucket.answeredIn.size,
  };
}

/** Свести ответы и результаты прохождений в разрезы по темам и подтемам. */
export function summariseTopics(input: TopicStatsInput): TopicStatsRow[] {
  const topics = new Map<string, { bucket: Bucket; subtopics: Map<string, Bucket>; storedName: string | null }>();
  const topicOf = (topicId: string) => {
    const topic = topics.get(topicId) ?? { bucket: emptyBucket(), subtopics: new Map<string, Bucket>(), storedName: null };
    topics.set(topicId, topic);
    return topic;
  };
  const subtopicOf = (subtopics: Map<string, Bucket>, name: string) => {
    const bucket = subtopics.get(name) ?? emptyBucket();
    subtopics.set(name, bucket);
    return bucket;
  };

  for (const fact of input.facts) {
    const topic = topicOf(fact.topicId);
    addAnswer(topic.bucket, fact);
    for (const name of new Set(fact.subtopics)) addAnswer(subtopicOf(topic.subtopics, name), fact);
  }
  for (const passage of input.results) {
    for (const [topicId, result] of passage) {
      const topic = topicOf(topicId);
      addResult(topic.bucket, result, result.thresholdPercent);
      topic.storedName ??= result.topicName;
      for (const [name, subtopic] of result.subtopics) {
        addResult(subtopicOf(topic.subtopics, name), subtopic, result.thresholdPercent);
      }
    }
  }

  const place = new Map((input.order ?? []).map((topicId, index) => [topicId, index]));
  const placeOf = (topicId: string) => place.get(topicId) ?? place.size;

  return [...topics.entries()].sort(([a], [b]) => placeOf(a) - placeOf(b)).map(([topicId, topic]) => {
    const rule = input.rules.get(topicId) ?? null;
    return {
      topicId,
      topicName: input.topicNameOf(topicId) ?? topic.storedName ?? "Без темы",
      ...summarise(topic.bucket, rule),
      subtopics: [...topic.subtopics.entries()]
        .map(([name, bucket]) => ({ name, ...summarise(bucket, rule) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  });
}
