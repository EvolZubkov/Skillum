/**
 * @module server/services/analytics/__tests__/slice-topics
 * @description PRD-56 FR-06: choosing the weakest topic of a slice.
 *
 * Only the rule of the choice is checked: the result of a topic is counted by `topic-stats`.
 */
import { describe, expect, it } from "vitest";

import { weakestTopic, type SliceTopicRow } from "../slice-topics";

const topic = (topicId: string, meanPercent: number | null, inSample: number): SliceTopicRow =>
  ({ topicId, topicName: `Тема ${topicId}`, meanPercent, inSample });

describe("weakestTopic", () => {
  it("names the topic with the lowest mean result", () => {
    expect(weakestTopic([topic("a", 82, 40), topic("b", 41, 40), topic("c", 63, 40)], 10)?.topicId).toBe("b");
  });

  it("does not take a topic with too few passages", () => {
    // A topic of three passages gives zero percent every now and then and would lead every slice,
    // drawing attention away from the real failure (the same rule as for the shares, FR-06d).
    expect(weakestTopic([topic("small", 0, 3), topic("real", 44, 40)], 10)?.topicId).toBe("real");
  });

  it("is silent when no topic has enough passages", () => {
    expect(weakestTopic([topic("a", 10, 2), topic("b", 20, 4)], 10)).toBeNull();
  });

  it("is silent about an adaptive test and a questionnaire: their topics have no result", () => {
    expect(weakestTopic([topic("a", null, 0), topic("b", null, 0)], 10)).toBeNull();
  });

  it("tells a zero result from the absence of one", () => {
    expect(weakestTopic([topic("none", null, 40), topic("zero", 0, 40)], 10)?.topicId).toBe("zero");
  });
});
