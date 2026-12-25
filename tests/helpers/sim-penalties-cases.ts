/**
 * @module tests/helpers/sim-penalties-cases
 * @description The inputs of the `penalties` golden (PLAN_sim_axes_scoring.md, task 1): every played
 * run of the reference scenario plus synthetic results that carry all six counters, graded on every
 * level of the chain «система → тест → вопрос». The golden file was taken on the code BEFORE step П4;
 * `tests/sim-penalties-unchanged.test.ts` replays the same inputs on the current code and demands the
 * same shares and the same compact `suspend_data` cells, byte for byte.
 *
 * The scoring levels are kept RAW here (what a test row and an override carry), not resolved: the
 * resolution itself is part of what must not change.
 */
import type { SimScoringLevel } from "@shared/sim/scoring";
import { playRun, type SimRunKind } from "./sim-runs";

/** One graded input: a run result and the two raw levels of the chain it is graded under. */
export interface SimPenaltiesCase {
  /** Stable key of the case in the golden file. */
  name: string;
  /** The run result, as the player hands it over. */
  answer: unknown;
  /** `tests.sim_scoring_json`; `null` — the test sets nothing. */
  testLevel: SimScoringLevel | null;
  /** `test_question_scoring.scoring_json` of the question; `null` — no override. */
  questionLevel: SimScoringLevel | null;
}

/** The played runs of `tests/helpers/sim-runs.ts`, every kind. */
const RUN_KINDS: readonly SimRunKind[] = ["success", "partial", "fail", "exited", "timeout", "keyboard", "menu", "scroll"];

/** Hand-made results with every counter set: the played runs leave most counters at zero. */
const SYNTHETIC: ReadonlyArray<{ name: string; answer: unknown }> = [
  {
    name: "synthetic-success-all-counts",
    answer: {
      outcome: "success",
      goal: { share: 1 },
      counts: { misses: 3, blocked: 2, wrongValues: 1, detours: 4, traps: 1, hints: 2, actions: 14 },
      durationMs: 95_400,
    },
  },
  {
    name: "synthetic-partial-all-counts",
    answer: {
      outcome: "partial",
      goal: { share: 0.6 },
      counts: { misses: 1, blocked: 1, wrongValues: 2, detours: 1, traps: 0, hints: 1, actions: 11 },
      durationMs: 61_200,
    },
  },
  {
    name: "synthetic-success-below-zero",
    answer: {
      outcome: "success",
      goal: { share: 1 },
      counts: { misses: 10, blocked: 5, wrongValues: 4, detours: 9, traps: 3, hints: 6, actions: 40 },
      durationMs: 299_000,
    },
  },
  { name: "synthetic-partial-no-share", answer: { outcome: "partial", goal: null, counts: { hints: 1 }, durationMs: 1000 } },
  { name: "synthetic-unanswered", answer: undefined },
];

/** The levels of the chain the inputs are graded on. */
const LEVELS: ReadonlyArray<{ name: string; testLevel: SimScoringLevel | null; questionLevel: SimScoringLevel | null }> = [
  { name: "system", testLevel: null, questionLevel: null },
  { name: "test-penalties", testLevel: { penalties: { miss: 0.05, trap: 0.3, hint: 0.1 }, countPartial: true }, questionLevel: null },
  {
    name: "question-override",
    testLevel: { penalties: { miss: 0.05, trap: 0.3, hint: 0.1 } },
    questionLevel: { penalties: { wrongValue: 0.1, detour: 0.03, hint: 0 } },
  },
  { name: "test-no-partial", testLevel: { countPartial: false }, questionLevel: null },
  { name: "question-no-partial", testLevel: { countPartial: true }, questionLevel: { countPartial: false } },
];

/** Every case of the golden: each run and each synthetic result on each level. */
export function simPenaltiesCases(): SimPenaltiesCase[] {
  const answers = [
    ...RUN_KINDS.map((kind) => ({ name: `run-${kind}`, answer: playRun(kind) as unknown })),
    ...SYNTHETIC,
  ];
  return answers.flatMap((a) =>
    LEVELS.map((l) => ({ name: `${a.name}@${l.name}`, answer: a.answer, testLevel: l.testLevel, questionLevel: l.questionLevel })),
  );
}

/** What one case grades to on both hosts. */
export interface SimPenaltiesGrade {
  /** Share of the price on the web (`scoreAnswer` with the scoring the test context resolves). */
  web: number;
  /** Share of the price in the package (`engine.js` over the real `TBTemplate` surface). */
  package: number;
  /** Share with no scoring at all — an old package and the system defaults. */
  unresolved: number;
  /** The compact `suspend_data` cell of the answer (`TBRunState.encodeAnswers`). */
  cell: string;
}
