/**
 * @module server/services/telemetry-answer
 * @description PLAN_sim_public_link_telemetry.md, task 2: how a live telemetry answer is written to `scorm_answers`.
 *
 * The package reports whether the answer is right and its points, but not the outcome in three states
 * (`scorm_answers.result`). Until this module the route left the column to its default, and EVERY live answer was
 * stored as «incorrect». The outcome is decided here, on the server, so packages already handed out need no rebuild.
 * The rules are the shared ones — the import of an LMS export and the web attempt read the same functions.
 */
import { sql } from "drizzle-orm";
import { isMeasurementOnly, isSimulation } from "@shared/questions/question-type";
import { isJudgedResult } from "@shared/sim/goal";
import type { InsertScormAnswer } from "@shared/schema";

/** The fields of the `answer` body the grade is read from. */
export interface TelemetryAnswerData {
  questionType?: string;
  userAnswer?: unknown;
  correctAnswer?: unknown;
  isCorrect?: boolean;
  points?: number;
  maxPoints?: number;
}

/** The graded columns of `scorm_answers`; at `neutral` there is nothing to grade and the rest is `null`. */
export interface TelemetryGrade {
  result: "correct" | "incorrect" | "neutral";
  isCorrect: boolean | null;
  points: number | null;
  maxPoints: number | null;
}

/**
 * Had the answer nothing to grade?
 *
 * A scenario is judged by its RUN: the test may use it as a simulation, and the run says so itself. A skipped scenario
 * has no run, and it is a zero: the package does not report a skip of an ungraded one.
 */
function isNeutral(data: TelemetryAnswerData): boolean {
  const type = data.questionType || "single";
  if (!isSimulation(type)) return isMeasurementOnly({ type, correctJson: data.correctAnswer });
  const run = data.userAnswer as Parameters<typeof isJudgedResult>[0];
  return run !== null && run !== undefined && !isJudgedResult(run);
}

/**
 * The outcome and the points of a live telemetry answer.
 *
 * @param data the `answer` body of the package
 * @returns values for `result`, `is_correct`, `points` and `max_points`
 */
export function gradeOfTelemetryAnswer(data: TelemetryAnswerData): TelemetryGrade {
  if (isNeutral(data)) return { result: "neutral", isCorrect: null, points: null, maxPoints: null };
  const isCorrect = !!data.isCorrect;
  return {
    result: isCorrect ? "correct" : "incorrect",
    isCorrect,
    points: data.points || 0,
    maxPoints: data.maxPoints || 1,
  };
}

/**
 * The answer a passage does not have: the question was delivered and skipped.
 *
 * `user_answer_json` is NOT NULL, and both `undefined` and `null` reach the driver as an absent value, so the row was
 * refused. JSON `null` is a value: the column takes it, and readers get the same `null`.
 */
const NO_ANSWER = sql`'null'::jsonb`;

/**
 * The value of `scorm_answers.user_answer_json`.
 *
 * @param answer the answer; absent — the question was skipped
 */
export function answerColumn(answer: unknown): InsertScormAnswer["userAnswerJson"] {
  return (answer ?? NO_ANSWER) as InsertScormAnswer["userAnswerJson"];
}
