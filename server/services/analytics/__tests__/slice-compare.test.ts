/**
 * @module server/services/analytics/__tests__/slice-compare
 * @description PRD-56 FR-07: what one slice contributes to the comparison, and the rows all the
 * slices share.
 *
 * The first card counts PEOPLE, everything below it counts passages. That is the main thing
 * checked here: a person with two attempts is one participant and two results.
 */
import { describe, expect, it } from "vitest";

import { summariseSpread } from "@shared/analytics/spread";

import type { Observation } from "../observations";
import { comparisonRows, compareSlice } from "../slice-compare";
import type { TopicStatsRow } from "../topic-stats";

let next = 0;

/** A completed passage judged as passed unless the test says otherwise. */
function run(over: Partial<Observation> = {}): Observation {
  next += 1;
  return {
    id: `o${next}`, source: "web", testId: "t", userId: null, participant: "", participantKey: null,
    participantId: `p${next}`, groupId: null, startedAt: new Date(0), finishedAt: new Date(1),
    durationMs: null, percent: 80, passed: true, earnedPoints: 8, possiblePoints: 10, outcome: "passed",
    adaptive: false, snapshotId: null, forms: {}, organization: null, unit: null, position: null,
    ...over,
  };
}

const range = (value: number) => ({ min: value, max: value });

/** A topic of a slice; `threshold: null` with results means the passages were not judged by it. */
function topic(over: Partial<TopicStatsRow> = {}): TopicStatsRow {
  return {
    topicId: "law", topicName: "Право", passedShare: null, correctShare: null,
    percents: summariseSpread([80]), points: summariseSpread([8]), maxPoints: range(10),
    threshold: range(70), thresholdPoints: range(7), inSample: 1, answeredIn: 1, subtopics: [],
    ...over,
  };
}

describe("compareSlice — people", () => {
  it("counts a person with two attempts once, and one passed attempt is enough", () => {
    const result = compareSlice([
      run({ participantId: "anna", passed: false, outcome: "failed", percent: 40 }),
      run({ participantId: "anna" }),
      run({ participantId: "boris", passed: false, outcome: "failed", percent: 30 }),
    ], []);

    expect(result).toMatchObject({ participants: 2, passedParticipants: 1 });
    expect(result.total.percents?.n).toBe(3);
  });

  it("leaves out unfinished passages and completed ones nobody graded", () => {
    const result = compareSlice([
      run(),
      run({ outcome: "incomplete", finishedAt: null, percent: null, passed: null }),
      run({ outcome: "completed", percent: null, passed: null, earnedPoints: null, possiblePoints: null }),
    ], []);

    expect(result.participants).toBe(1);
  });

  it("takes a participant without an identity for a separate person", () => {
    expect(compareSlice([run({ participantId: null }), run({ participantId: null })], []).participants).toBe(2);
  });

  it("does not say «nobody passed» where nobody was judged", () => {
    expect(compareSlice([run({ passed: null, outcome: "completed" })], []).passedParticipants).toBeNull();
  });

  it("counts adaptive passages as people but not as results: the result is a level", () => {
    const result = compareSlice([run({ adaptive: true }), run({ adaptive: true, percent: null })], []);

    expect(result).toMatchObject({ participants: 2, passedParticipants: 2 });
    expect(result.total).toMatchObject({ percents: null, points: null, maxPoints: null });
  });
});

describe("compareSlice — results", () => {
  it("summarises the total in percent and in points, with the range of the maximum", () => {
    const { total } = compareSlice([
      run({ percent: 50, earnedPoints: 5, possiblePoints: 10 }),
      run({ percent: 100, earnedPoints: 12, possiblePoints: 12 }),
    ], []);

    expect(total.percents).toEqual(summariseSpread([50, 100]));
    expect(total.points).toEqual(summariseSpread([5, 12]));
    expect(total.maxPoints).toEqual({ min: 10, max: 12 });
  });

  it("keeps a passage whose points were not reported in the percents only", () => {
    const { total } = compareSlice([run({ earnedPoints: null, possiblePoints: null }), run()], []);

    expect(total.percents?.n).toBe(2);
    expect(total.points?.n).toBe(1);
  });

  it("hands over the topics with their own numbers of passages", () => {
    const result = compareSlice([run(), run()], [topic({ subtopics: [{ ...topic(), name: "Договоры" }] })]);

    expect(result.topics).toEqual([{
      topicId: "law",
      percents: summariseSpread([80]), points: summariseSpread([8]), maxPoints: range(10),
      subtopics: [{
        name: "Договоры", percents: summariseSpread([80]), points: summariseSpread([8]), maxPoints: range(10),
      }],
    }]);
  });
});

describe("comparisonRows", () => {
  it("unites the topics of all the slices in the order of the test", () => {
    const rows = comparisonRows([
      [topic({ topicId: "b", topicName: "Вторая" })],
      [topic({ topicId: "a", topicName: "Первая" }), topic({ topicId: "x", topicName: "Удалённая" })],
    ], ["a", "b"]);

    expect(rows.map(row => row.topicName)).toEqual(["Первая", "Вторая", "Удалённая"]);
  });

  it("unites the subtopics, alphabetically", () => {
    const sub = (name: string) => ({ ...topic(), name });
    const rows = comparisonRows([
      [topic({ subtopics: [sub("Сделки")] })], [topic({ subtopics: [sub("Договоры"), sub("Сделки")] })],
    ], []);

    expect(rows[0].subtopics).toEqual(["Договоры", "Сделки"]);
  });

  it("names the threshold only when every slice was judged by the same one", () => {
    const thresholdOf = (...slices: Array<Partial<TopicStatsRow>>) =>
      comparisonRows(slices.map(over => [topic(over)]), [])[0].threshold;

    expect(thresholdOf({}, {})).toBe(70);
    expect(thresholdOf({}, { threshold: range(60) })).toBeNull();
    expect(thresholdOf({ threshold: { min: 60, max: 70 } }, {})).toBeNull();
    expect(thresholdOf({}, { threshold: null })).toBeNull();
    // A slice without passages in the topic was judged by nothing: it has no say.
    expect(thresholdOf({}, { threshold: range(60), inSample: 0 })).toBe(70);
    expect(thresholdOf({ threshold: null, inSample: 0 })).toBeNull();
  });
});
