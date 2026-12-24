/**
 * @module features/analytics/slices/comparison
 * @description PRD-56 FR-07: the answer of `GET /api/analytics/slices/compare` and the rows the
 * plot and the summary of the comparison share.
 */
import type { BoxPlotSpread } from "@skillum/ui-kit";

import { percentNumber } from "../format";

/** Results of the test, a topic or a subtopic over the passages of one slice. */
export interface MeasureResultView {
  /** Results in percent; `null` — no passage has one. */
  percents: BoxPlotSpread | null;
  /** The same results in points. */
  points: BoxPlotSpread | null;
  /** Possible points: variants of delivery make them differ. */
  maxPoints: { min: number; max: number } | null;
}

/** One compared slice. */
export interface ComparedSlice {
  id: string;
  name: string;
  /** People with a final result. */
  participants: number;
  /** Those of them who passed; `null` — nobody was judged. */
  passedParticipants: number | null;
  total: MeasureResultView;
  topics: Array<MeasureResultView & { topicId: string; subtopics: Array<MeasureResultView & { name: string }> }>;
}

/** Answer of the comparison. */
export interface ComparisonView {
  minObservations: number;
  /** An adaptive test has no result in percent: its topics end with a level. */
  adaptive: boolean;
  /** Whether the test can be passed at all. */
  passCriterion: boolean;
  /** Threshold of the test in percent. */
  threshold: number | null;
  /** Colours of the difference matrices, set for the installation. */
  differenceColors: { higher: string; lower: string };
  rows: Array<{ topicId: string; topicName: string; threshold: number | null; subtopics: string[] }>;
  slices: ComparedSlice[];
}

/** Units of the summary and of the matrices. */
export type Unit = "percent" | "points";

/** One row: the test, a topic or a subtopic, with a result of every slice. */
export interface ComparisonRow {
  key: string;
  name: string;
  kind: "total" | "topic" | "subtopic";
  topicId: string | null;
  threshold: number | null;
  /** Set on a topic with subtopics: whether they are shown. */
  open?: boolean;
  /** In the order of the slices; `null` — the slice had no such topic. */
  results: Array<MeasureResultView | null>;
}

/** The row of the whole test. */
export function totalRow(data: ComparisonView): ComparisonRow {
  return {
    key: "total", name: "Итог по тесту", kind: "total", topicId: null, threshold: data.threshold,
    results: data.slices.map(slice => slice.total),
  };
}

/** The rows of one topic: itself and its subtopics under the threshold of the topic. */
export function topicRows(data: ComparisonView, topic: ComparisonView["rows"][number]): ComparisonRow[] {
  const { topicId, topicName, threshold, subtopics } = topic;
  const ofSlices = data.slices.map(slice => slice.topics.find(item => item.topicId === topicId) ?? null);
  return [
    { key: topicId, name: topicName, kind: "topic", topicId, threshold, results: ofSlices },
    ...subtopics.map((name): ComparisonRow => ({
      key: `${topicId}:${name}`, name, kind: "subtopic", topicId, threshold,
      results: ofSlices.map(result => result?.subtopics.find(item => item.name === name) ?? null),
    })),
  ];
}

/**
 * Rows of the plot and of the summary: the test, the topics, the subtopics of the open ones.
 *
 * @param data the comparison
 * @param open topics whose subtopics are shown
 */
export function comparisonRows(data: ComparisonView, open: ReadonlySet<string>): ComparisonRow[] {
  return [totalRow(data), ...data.rows.flatMap(topic => {
    const [head, ...subtopics] = topicRows(data, topic);
    if (subtopics.length === 0) return [head];
    const isOpen = open.has(topic.topicId);
    return [{ ...head, open: isOpen }, ...(isOpen ? subtopics : [])];
  })];
}

/** Summary of a result in the chosen units. */
export function spreadOf(result: MeasureResultView | null, unit: Unit): BoxPlotSpread | null {
  return (unit === "percent" ? result?.percents : result?.points) ?? null;
}

/** Possible points of a row over all the slices; `null` — nobody has a result in points. */
export function maxPointsOf(row: ComparisonRow): { min: number; max: number } | null {
  const ranges = row.results.flatMap(result => result?.maxPoints ?? []);
  return ranges.length === 0 ? null : {
    min: Math.min(...ranges.map(range => range.min)),
    max: Math.max(...ranges.map(range => range.max)),
  };
}

/** A number of the comparison: to one decimal, with a comma. */
export function number(value: number): string {
  return percentNumber(value, { precise: true });
}
