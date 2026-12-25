/**
 * @module server/services/sim/graded-answer
 *
 * «Сценарий в ИС»: the answer of a scenario question the server grades (Э4 + step П4, П4-9). The posted
 * result is not trusted — a forged outcome or forged axes are easier to make than a forged protocol. The
 * protocol is replayed by the same engine against the stored scenario (`shared/sim/replay`), and the
 * replayed result is graded by the shared `gradeSimRun` with the scoring resolved for the question in this
 * test and the optimum baked for its content: the route, the optimum and, under the axes model, the axes the
 * server stores are its own.
 *
 * Step П4б (П4б-5, П4б-8): whether the run judges its goal and with which overrides of the goal checks is
 * the TEST's decision, read from the resolved scoring — never from the posted result, so a forged
 * `judged: false` cannot turn a graded run into an observed one.
 *
 * One function for every place that grades a posted scenario answer: the finish of an attempt and the
 * read-only results of one section, so the section screen and the final result cannot differ.
 */
import type { QuestionScoring } from "@shared/schema";
import { gradeSimRun, judgesRun } from "@shared/sim/grade";
import { scenarioHasGoal } from "@shared/sim/goal";
import { replayRun } from "@shared/sim/replay";
import { scenarioOf } from "@shared/sim/upgrade";
import { optimumForQuestion } from "./optimum-cache";

/** The graded answer and whether the posted result agreed with its own protocol. */
export interface GradedSimAnswer {
  answer: unknown;
  consistent: boolean;
}

/**
 * Replay and grade a posted scenario answer.
 *
 * @param question The question row the attempt is graded against (live or from its snapshot).
 * @param posted What the browser posted for the question.
 * @param scoring The effective scoring of the question in the test (`{ kind: "simulation", … }`).
 * @returns The posted answer untouched when the question has no readable scenario.
 */
export function gradedSimAnswer(
  question: { id: string; dataJson: unknown },
  posted: unknown,
  scoring: QuestionScoring | null | undefined,
): GradedSimAnswer {
  const scenario = scenarioOf(question.dataJson);
  if (!scenario) return { answer: posted, consistent: true };
  const sim = scoring?.kind === "simulation" ? scoring : null;
  const verdict = replayRun(scenario, posted, {
    judged: judgesRun({ hasGoal: scenarioHasGoal(scenario) }, sim),
    ...(sim?.checks ? { checks: sim.checks } : {}),
  });
  return {
    answer: gradeSimRun(scenario, verdict.result, sim, optimumForQuestion(question)),
    consistent: verdict.consistent,
  };
}
