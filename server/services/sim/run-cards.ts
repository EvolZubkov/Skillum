/**
 * @module server/services/sim/run-cards
 *
 * «Сценарий в ИС», step П4в (П4в-4): the cards of the results sub-block «Практические задания» for one web
 * attempt. The server only gathers what the shared builder needs — the delivered scenario questions in the
 * order of delivery, their stored (already graded) answers, the scoring resolved for each question in the
 * test and the optimum baked for its content; the card itself is `shared/sim/run-card`, the same function
 * the SCORM package runs, so the two hosts print one card.
 *
 * Everything is read from the source the attempt was delivered from (live storage or its publication
 * snapshot): a finished attempt is described by the content it was taken on.
 */
import { isSimulation } from "@shared/questions/question-type";
import { simRunCard, type SimRunCard } from "@shared/sim/run-card";
import { scenarioOf } from "@shared/sim/upgrade";
import type { SimScoringInput } from "@shared/sim/grade";
import { loadTestScoringContext } from "../effective-scoring";
import type { TestDataSource } from "../test-snapshot";
import { optimumForQuestion } from "./optimum-cache";

/** The part of an attempt the cards are built from. */
export interface RunCardsAttempt {
  testId: string;
  variantJson: unknown;
  answersJson: unknown;
}

/** The delivered question ids, section by section, in the order of delivery. */
function deliveredIds(variantJson: unknown): string[] {
  const sections = (variantJson as { sections?: Array<{ questionIds?: unknown }> } | null)?.sections;
  if (!Array.isArray(sections)) return [];
  const out: string[] = [];
  for (const section of sections) {
    if (!Array.isArray(section?.questionIds)) continue;
    for (const id of section.questionIds) if (typeof id === "string" && !out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * The cards of the scenario questions an attempt delivered.
 *
 * @param src The data source of the attempt's delivery.
 * @param attempt The attempt: its variant and stored answers.
 * @returns One card per delivered scenario question; empty when the attempt delivered none.
 */
export async function simRunCardsForAttempt(src: TestDataSource, attempt: RunCardsAttempt): Promise<SimRunCard[]> {
  const ids = deliveredIds(attempt.variantJson);
  if (ids.length === 0) return [];
  const questions = (await src.getQuestionsByIds(ids)).filter((q) => isSimulation(q.type));
  if (questions.length === 0) return [];
  const byId = new Map(questions.map((q) => [q.id, q]));
  const scoring = await loadTestScoringContext(attempt.testId, src);
  const answers = (attempt.answersJson ?? {}) as Record<string, unknown>;
  const cards: SimRunCard[] = [];
  for (const id of ids) {
    const q = byId.get(id);
    if (!q) continue;
    const effective = scoring.resolve(q).scoring;
    const sim = effective?.kind === "simulation" ? (effective as unknown as SimScoringInput) : null;
    cards.push(
      simRunCard({
        scenario: scenarioOf(q.dataJson),
        answer: answers[id],
        scoring: sim,
        optimum: optimumForQuestion(q),
        fallbackTitle: typeof q.prompt === "string" ? q.prompt : "",
      }),
    );
  }
  return cards;
}
