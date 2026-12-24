/**
 * @module server/services/analytics/__tests__/question-presentation.test
 * @description Customer feedback, block 4: how many times a question was shown and answered.
 */
import { describe, expect, it } from "vitest";

import type { AnswerFact } from "../answers";
import type { Observation } from "../observations";
import { countPresentations, deliveredOfWeb, questionPresentation, type PresentedPassage } from "../question-presentation";
import type { ResponseFact } from "../response-matrix";

const passage = (id: string, over: Partial<PresentedPassage> = {}): PresentedPassage => ({
  id, source: "web", finished: true, adaptive: false, delivered: null, ...over,
});
const fact = (attemptId: string, questionId: string, over: Partial<AnswerFact> = {}): AnswerFact => ({
  attemptId, questionId, result: "correct", source: "web", latencyMs: null,
  earnedPoints: 1, possiblePoints: 1, answer: 0, ...over,
});

describe("countPresentations", () => {
  it("counts passages, not people, and a skip is a presentation without an answer", () => {
    const result = countPresentations(
      [passage("a1", { delivered: ["q1", "q2"] }), passage("a2", { delivered: ["q1", "q2"] })],
      [fact("a1", "q1"), fact("a1", "q2"), fact("a2", "q1")],
    );
    expect(result.byQuestion.get("q1")).toEqual({ presentations: 2, answers: 2, skipShare: 0 });
    expect(result.byQuestion.get("q2")).toEqual({ presentations: 2, answers: 1, skipShare: 50 });
    expect(result.unknownPassages).toBe(0);
  });

  it("a delivered question nobody answered is still there", () => {
    const result = countPresentations([passage("a1", { delivered: ["q1"] })], []);
    expect(result.byQuestion.get("q1")).toEqual({ presentations: 1, answers: 0, skipShare: 100 });
  });

  it("a blank answer row of an import is a presentation, not an answer", () => {
    const result = countPresentations(
      [passage("i1", { source: "import", delivered: ["q1"] })],
      [fact("i1", "q1", { source: "import", answer: null, result: "incorrect", earnedPoints: null })],
    );
    expect(result.byQuestion.get("q1")).toEqual({ presentations: 1, answers: 0, skipShare: 100 });
  });

  it("an import without a stored set is exact: its rows are the delivered set", () => {
    const result = countPresentations([passage("i1", { source: "import" })], [fact("i1", "q1", { source: "import" })]);
    expect(result.unknownPassages).toBe(0);
    expect(result.byQuestion.get("q1")).toEqual({ presentations: 1, answers: 1, skipShare: 0 });
  });

  it("telemetry without a set gives a lower bound and stays out of the skip share", () => {
    const result = countPresentations(
      [
        passage("t1", { source: "telemetry" }),
        passage("t2", { source: "telemetry", delivered: ["q1", "q2"] }),
      ],
      [fact("t1", "q1", { source: "telemetry" }), fact("t2", "q2", { source: "telemetry" })],
    );
    expect(result.unknownPassages).toBe(1);
    expect(result.byQuestion.get("q1")).toEqual({ presentations: 2, answers: 1, skipShare: 100 });
    expect(result.byQuestion.get("q2")).toEqual({ presentations: 1, answers: 1, skipShare: 0 });
  });

  it("the skip share is unknown when no passage with the question has its set", () => {
    const result = countPresentations(
      [passage("t1", { source: "telemetry" })], [fact("t1", "q1", { source: "telemetry" })],
    );
    expect(result.byQuestion.get("q1")).toEqual({ presentations: 1, answers: 1, skipShare: null });
  });

  it("an adaptive passage shows exactly what was answered", () => {
    const result = countPresentations(
      [passage("t1", { source: "telemetry", adaptive: true, delivered: ["q1", "q2", "q3"] })],
      [fact("t1", "q1", { source: "telemetry" })],
    );
    expect(result.unknownPassages).toBe(0);
    expect(result.byQuestion.get("q1")).toEqual({ presentations: 1, answers: 1, skipShare: 0 });
    expect(result.byQuestion.has("q2")).toBe(false);
  });

  it("an unfinished passage is not counted, and neither is an answer outside the selection", () => {
    const result = countPresentations(
      [passage("a1", { finished: false, delivered: ["q1"] })], [fact("a1", "q1"), fact("zz", "q1")],
    );
    expect(result.byQuestion.size).toBe(0);
  });

  it("two telemetry rows of one question in one passage are one answer", () => {
    const result = countPresentations(
      [passage("t1", { source: "telemetry", delivered: ["q1"] })],
      [fact("t1", "q1", { source: "telemetry" }), fact("t1", "q1", { source: "telemetry" })],
    );
    expect(result.byQuestion.get("q1")).toEqual({ presentations: 1, answers: 1, skipShare: 0 });
  });
});

describe("deliveredOfWeb", () => {
  it("reads the sections; an adaptive attempt has no set of its own", () => {
    expect(deliveredOfWeb({ sections: [{ questionIds: ["q1"] }, { questionIds: ["q2"] }] })).toEqual(["q1", "q2"]);
    expect(deliveredOfWeb({ topics: [{ levelsState: [{ questionIds: ["q1"] }] }] })).toBeNull();
    expect(deliveredOfWeb(null)).toBeNull();
  });
});

/** One question on its own page and in the bank: the same counts from the response matrix. */
describe("questionPresentation", () => {
  const observation = (id: string, source: "web" | "telemetry" | "import", outcome = "passed") =>
    ({ id, source, outcome, adaptive: false }) as unknown as Observation;
  const response = (observationId: string, source: "web" | "telemetry" | "import", answer: unknown, psychoHash = "v1") =>
    ({ observationId, source, questionId: "q1", outcome: answer === undefined ? "incorrect" : "correct", answer, psychoHash, latencyMs: null, score: answer === undefined ? 0 : 1, maxScore: 1 }) as unknown as ResponseFact;
  const matrix = {
    observations: [
      observation("w1", "web"), observation("w2", "web"), observation("w3", "web", "incomplete"),
      observation("t1", "telemetry"), observation("t2", "telemetry"), observation("t3", "telemetry"),
    ],
    responses: [
      response("w1", "web", 0), response("w2", "web", undefined, "v2"),
      response("t1", "telemetry", 1), response("t2", "telemetry", 1, "v2"),
    ],
    // t1 and t3 reported their sets, t2 did not.
    delivered: new Map([["t1", ["q1"]], ["t3", ["q1", "q2"]]]),
  };

  it("counts the passages the question was shown in, whatever the source", () => {
    // w2 skipped, t3 was shown the question and sent no row; t2 proves only its answer.
    expect(questionPresentation("q1", matrix)).toEqual({ presentations: 5, answers: 3, skipShare: 50, unknownPassages: 1 });
  });

  it("for one edition only its own passages count: an unanswered set does not name the edition", () => {
    expect(questionPresentation("q1", matrix, "v1")).toEqual({ presentations: 2, answers: 2, skipShare: 0, unknownPassages: 0 });
    expect(questionPresentation("q1", matrix, "v2")).toEqual({ presentations: 2, answers: 1, skipShare: 100, unknownPassages: 1 });
  });

  it("a question nobody saw is zero", () => {
    expect(questionPresentation("q9", matrix)).toMatchObject({ presentations: 0, answers: 0, skipShare: null });
  });
});
