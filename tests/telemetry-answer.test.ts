/**
 * @module tests/telemetry-answer
 * @description PLAN_sim_public_link_telemetry.md, task 2: the outcome of a live telemetry answer is decided by the
 * server — correct, incorrect or neutral — and a neutral answer carries no points.
 */
import { describe, it, expect } from "vitest";
import { gradeOfTelemetryAnswer } from "../server/services/telemetry-answer";

const NEUTRAL = { result: "neutral", isCorrect: null, points: null, maxPoints: null };
const run = (extra: Record<string, unknown>) => ({ outcome: "goal", ...extra });

describe("gradeOfTelemetryAnswer", () => {
  it.each([
    ["a full answer", { questionType: "single", isCorrect: true, points: 1, maxPoints: 1, userAnswer: 0, correctAnswer: { correctIndex: 0 } },
      { result: "correct", isCorrect: true, points: 1, maxPoints: 1 }],
    ["a partial answer keeps its share", { questionType: "multiple", isCorrect: false, points: 0.5, maxPoints: 1, userAnswer: [0], correctAnswer: { correctIndices: [0, 1] } },
      { result: "incorrect", isCorrect: false, points: 0.5, maxPoints: 1 }],
    ["a scale with a key is graded", { questionType: "scale", isCorrect: true, points: 2, maxPoints: 2, userAnswer: 1, correctAnswer: { correctIndex: 1 } },
      { result: "correct", isCorrect: true, points: 2, maxPoints: 2 }],
    ["a scale without a key", { questionType: "scale", isCorrect: false, points: 0, maxPoints: 1, userAnswer: 1, correctAnswer: {} }, NEUTRAL],
    ["an allocation", { questionType: "allocation", isCorrect: false, points: 0, maxPoints: 1, userAnswer: [3, 2] }, NEUTRAL],
    ["a long text", { questionType: "long", isCorrect: false, points: 0, maxPoints: 1, userAnswer: "текст" }, NEUTRAL],
    ["a judged run with a slip", { questionType: "simulation", isCorrect: false, points: 0.75, maxPoints: 1, userAnswer: run({ judged: true }) },
      { result: "incorrect", isCorrect: false, points: 0.75, maxPoints: 1 }],
    ["a judged clean run", { questionType: "simulation", isCorrect: true, points: 1, maxPoints: 1, userAnswer: run({ judged: true }) },
      { result: "correct", isCorrect: true, points: 1, maxPoints: 1 }],
    ["a run that was not judged", { questionType: "simulation", isCorrect: false, points: 0, maxPoints: 1, userAnswer: run({ judged: false }) }, NEUTRAL],
    ["an older run read by its outcome", { questionType: "simulation", isCorrect: false, points: 0, maxPoints: 1, userAnswer: { outcome: "finale" } }, NEUTRAL],
    ["a skipped scenario is a zero, not a neutral", { questionType: "simulation", isCorrect: false, points: 0, maxPoints: 1 },
      { result: "incorrect", isCorrect: false, points: 0, maxPoints: 1 }],
    ["an answer without points keeps the defaults", { questionType: "single", isCorrect: false, userAnswer: 0 },
      { result: "incorrect", isCorrect: false, points: 0, maxPoints: 1 }],
  ])("%s", (_name, data, expected) => {
    expect(gradeOfTelemetryAnswer(data)).toEqual(expected);
  });
});
