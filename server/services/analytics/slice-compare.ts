/**
 * @module server/services/analytics/slice-compare
 * @description PRD-56 FR-07: what one slice contributes to the comparison «Результат и темы».
 *
 * Two units of counting live side by side and must not be mixed. The card «Итоги прохождения»
 * counts PEOPLE: one who passed on the second attempt has passed. The distribution, the summary and
 * the differences count PASSAGES, exactly as the «Обзор» of the test does, so the same selection
 * gives the same numbers on both screens.
 *
 * Nothing is compared or rounded here: differences are drawn by the screen from these summaries.
 */

import { summariseSpread, type Spread } from "@shared/analytics/spread";

import type { Observation } from "./observations";
import type { SubtopicStatsRow, TopicStatsRow, ValueRange } from "./topic-stats";

/** Result of the test, a topic or a subtopic over the passages of a slice. */
export interface MeasureResult {
  /** Results in percent; `null` — no passage has one. */
  percents: Spread | null;
  /** The same results in points. */
  points: Spread | null;
  /** Possible points: variants of delivery make them differ between passages. */
  maxPoints: ValueRange | null;
}

/** Result of a topic together with its subtopics. */
export interface TopicMeasureResult extends MeasureResult {
  topicId: string;
  subtopics: Array<MeasureResult & { name: string }>;
}

/** One slice of the comparison. */
export interface SliceComparison {
  /** Unique people with a valid final result. */
  participants: number;
  /** Those of them who passed at least one selected attempt; `null` — nobody was judged. */
  passedParticipants: number | null;
  total: MeasureResult;
  topics: TopicMeasureResult[];
}

/** A row all the compared slices share. */
export interface ComparisonRow {
  topicId: string;
  topicName: string;
  /** The threshold in percent when every slice was judged by the same one, otherwise `null`. */
  threshold: number | null;
  /** Names of the subtopics, alphabetically. */
  subtopics: string[];
}

/** An adaptive passage ends with a level, so it is valid without a percent. */
function hasFinalResult(o: Observation): boolean {
  return o.outcome !== "incomplete" && (o.adaptive || o.percent !== null || o.passed !== null);
}

/** Who passed the test: a passage without a known participant is a person of its own. */
function personOf(o: Observation): string {
  return o.participantId ?? o.id;
}

/** The part of the statistics of a topic the comparison prints. */
function measureOf({ percents, points, maxPoints }: TopicStatsRow | SubtopicStatsRow): MeasureResult {
  return { percents, points, maxPoints };
}

/**
 * Count one slice.
 *
 * @param observations passages of the slice
 * @param topics statistics of the topics over the same passages
 */
export function compareSlice(
  observations: readonly Observation[],
  topics: readonly TopicStatsRow[],
): SliceComparison {
  const valid = observations.filter(hasFinalResult);
  const judged = valid.filter(o => o.passed !== null);
  const graded = valid.filter(o => !o.adaptive && o.percent !== null);
  const scored = graded.filter(o => o.earnedPoints !== null && o.possiblePoints !== null);
  const possible = scored.map(o => o.possiblePoints as number);

  return {
    participants: new Set(valid.map(personOf)).size,
    passedParticipants: judged.length > 0
      ? new Set(judged.filter(o => o.passed).map(personOf)).size
      : null,
    total: {
      percents: summariseSpread(graded.map(o => o.percent as number)),
      points: summariseSpread(scored.map(o => o.earnedPoints as number)),
      maxPoints: possible.length > 0 ? { min: Math.min(...possible), max: Math.max(...possible) } : null,
    },
    topics: topics.map(topic => ({
      topicId: topic.topicId,
      ...measureOf(topic),
      subtopics: topic.subtopics.map(subtopic => ({ name: subtopic.name, ...measureOf(subtopic) })),
    })),
  };
}

/**
 * The single threshold of a topic over all the slices.
 *
 * A slice without passages in the topic has no say; one whose passages were judged by another
 * threshold, by several of them or by none leaves the row without a line.
 */
function commonThreshold(topics: readonly TopicStatsRow[]): number | null {
  const ranges = topics.filter(topic => topic.inSample > 0).map(topic => topic.threshold);
  const value = ranges[0]?.min ?? null;
  return value !== null && ranges.every(range => range?.min === value && range.max === value) ? value : null;
}

/**
 * Rows of the comparison: the union of the topics of all the slices.
 *
 * A topic one of the groups was never given stays in the list — its absence is a fact about the
 * comparison.
 *
 * @param slices statistics of the topics of every slice
 * @param order topics in the order of the test's sections; the rest go last
 */
export function comparisonRows(
  slices: ReadonlyArray<readonly TopicStatsRow[]>,
  order: readonly string[],
): ComparisonRow[] {
  const byTopic = new Map<string, TopicStatsRow[]>();
  for (const topic of slices.flat()) {
    byTopic.set(topic.topicId, [...(byTopic.get(topic.topicId) ?? []), topic]);
  }
  const placeOf = (topicId: string) => {
    const place = order.indexOf(topicId);
    return place < 0 ? order.length : place;
  };

  return [...byTopic.entries()]
    .sort(([a], [b]) => placeOf(a) - placeOf(b))
    .map(([topicId, topics]) => ({
      topicId,
      topicName: topics[0].topicName,
      threshold: commonThreshold(topics),
      subtopics: [...new Set(topics.flatMap(topic => topic.subtopics.map(subtopic => subtopic.name)))]
        .sort((a, b) => a.localeCompare(b)),
    }));
}
