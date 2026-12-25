/**
 * @module tests/helpers/sim-penalties-grade
 * @description Grades a `penalties` golden case (`tests/helpers/sim-penalties-cases.ts`) the way the two
 * hosts do: the web resolves the chain through `buildTestScoringContext` and scores with `scoreAnswer`; the
 * package bakes the same resolved scoring and scores with the plain-JS `engine.js`, which delegates to the
 * shared bundle — here the real `TBTemplate` surface (`shared/template/runtime-entry`) — and keeps the
 * answer in `cmi.suspend_data` through `TBRunState`.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as TBTemplate from "@shared/template/runtime-entry";
import { scoreAnswer } from "@shared/scoring/engine";
import type { Question, QuestionScoring, TestQuestionScoring } from "@shared/schema";
import { buildTestScoringContext } from "../../server/services/effective-scoring";
import type { SimPenaltiesCase, SimPenaltiesGrade } from "./sim-penalties-cases";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

// eslint-disable-next-line @typescript-eslint/no-implied-eval
const PackageEngine = new Function(
  "TBTemplate",
  `${read("server/scorm/template/app/utils/qtype.js")}\n${read("server/scorm/template/app/scoring/engine.js")}\n;return ScoringEngine;`,
)(TBTemplate) as { scoreAnswer: (input: unknown) => { ratio: number } };

// eslint-disable-next-line @typescript-eslint/no-implied-eval
const TBRunState = new Function(`${read("server/scorm/template/app/utils/scorm/runState.js")}\nreturn TBRunState;`)() as {
  encodeAnswers: (answers: unknown[], questions: Array<{ type: string }>) => string;
};

const QUESTION = { id: "q-sim", topicId: "t-sim", type: "simulation", contentHash: "h" } as unknown as Question;

/** Grade one case on both hosts. */
export function gradeSimPenaltiesCase(c: SimPenaltiesCase): SimPenaltiesGrade {
  const overrides = c.questionLevel
    ? [{ questionId: QUESTION.id, points: null, scoringJson: { kind: "simulation", ...c.questionLevel } as QuestionScoring, difficulty: null, pinnedContentHash: null } as unknown as TestQuestionScoring]
    : [];
  const ctx = buildTestScoringContext(
    { defaultQuestionPoints: null, simScoringJson: c.testLevel as never },
    [],
    overrides,
  );
  const scoring = ctx.resolve(QUESTION).scoring;
  // The package bakes the resolved scoring as JSON: a round trip drops nothing a real bake keeps.
  const baked = JSON.parse(JSON.stringify(scoring ?? null));
  return {
    web: scoreAnswer({ type: "simulation", correct: {}, answer: c.answer as never, scoring }).ratio,
    package: PackageEngine.scoreAnswer({ type: "simulation", correct: {}, answer: c.answer, scoring: baked }).ratio,
    unresolved: PackageEngine.scoreAnswer({ type: "simulation", correct: {}, answer: c.answer }).ratio,
    cell: TBRunState.encodeAnswers([c.answer], [{ type: "simulation" }]),
  };
}
