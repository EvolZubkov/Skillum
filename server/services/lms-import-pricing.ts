/**
 * @module server/services/lms-import-pricing
 * @description Points of an imported answer (#54). An LMS report export carries the verdict of an answer
 * but, for packages built before PRD-54 decision 13, not its share of the price: a partly right answer
 * arrived as «incorrect» and lost its points, while live telemetry of the same run kept them.
 *
 * The points are counted ONCE, while the file is being written, and only from the published version the
 * package was built from (`meta_test_version`) — the content the participant actually saw. The live test
 * is never used: a plausible number would be worse than an honest gap. The verdict stays the LMS's own.
 */
import type { Question } from "@shared/schema";
import type { Answer, CorrectData, QuestionType } from "@shared/scoring/engine";
import { scoreAnswer } from "@shared/scoring/engine";
import { checkRuleSet, type AnswerRuleSet } from "@shared/answer-check";
import { isTextEntry } from "@shared/questions/question-type";
import { config } from "../config";
import { attachRegexVerdicts, type VerdictTarget } from "./answer-check-verdicts";
import { loadTestScoringContext, type TestScoringContext } from "./effective-scoring";
import { snapshotDataSource, type TestSnapshotContent } from "./test-snapshot";

/** Points and their ceiling, in the units live telemetry uses: the price of the question in the test. */
export interface ImportedPoints {
  points: number;
  maxPoints: number;
}

/** Prices the answers of the runs of one published version. */
export interface ImportPricing {
  /** The question as the version delivered it; `undefined` when the version does not have it. */
  questionOf(questionId: string): Question | undefined;
  /**
   * Points for a share the package reported itself. The share is not recounted, only priced.
   *
   * @returns `null` when the version does not price the question.
   */
  pointsOfShare(questionId: string, share: number): ImportedPoints | null;
  /**
   * Counts the points of an answer by the version's key and scoring rule.
   *
   * @param questionId - the question.
   * @param answer - the decoded answer; `null` for a skipped question.
   * @returns `null` when the version does not price the question or the check did not finish.
   */
  pointsOfAnswer(questionId: string, answer: unknown): Promise<ImportedPoints | null>;
}

/**
 * Builds the pricing of one published version.
 *
 * @param testId - the test.
 * @param content - the frozen content of the version.
 */
export async function loadImportPricing(testId: string, content: TestSnapshotContent): Promise<ImportPricing> {
  const context: TestScoringContext = await loadTestScoringContext(testId, snapshotDataSource(content));
  const byId = new Map(Object.values(content.questionsByTopic ?? {}).flat().map((q) => [q.id, q]));

  const priced = (questionId: string, ratio: number): ImportedPoints | null => {
    const question = byId.get(questionId);
    if (!question) return null;
    const price = context.resolve(question).points;
    return price > 0 ? { points: ratio * price, maxPoints: price } : null;
  };

  return {
    questionOf: (questionId) => byId.get(questionId),
    pointsOfShare: priced,
    async pointsOfAnswer(questionId, answer) {
      const question = byId.get(questionId);
      if (!question) return null;
      const target: VerdictTarget = {
        type: question.type,
        correct: question.correctJson ?? {},
        answer,
      };
      // An author's expression runs in a worker with a budget, as when a web attempt is graded.
      await attachRegexVerdicts([target], config.limits.answerCheckBudgetMs);
      // The expression ran out of its budget: the answer is unchecked, not wrong.
      if (
        target.ruleVerdicts && isTextEntry(question.type) && typeof answer === "string"
        && checkRuleSet(target.correct as AnswerRuleSet, answer, target.ruleVerdicts).pending
      ) return null;
      const { ratio } = scoreAnswer({
        type: question.type as QuestionType,
        correct: target.correct as CorrectData,
        answer: answer as Answer,
        scoring: context.resolve(question).scoring,
        ...(target.ruleVerdicts ? { verdicts: target.ruleVerdicts } : {}),
      });
      return priced(questionId, ratio);
    },
  };
}
