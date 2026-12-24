/**
 * @module server/services/analytics/question-presentation
 * @description Customer feedback, block 4 (document, section 6.1): how many times a question was
 * SHOWN and how many times it was ANSWERED in the selected passages.
 *
 * The unit is a passage, not a person: three attempts of one participant are three presentations.
 * Only finished passages count, whichever source they came from.
 *
 * What was shown is known differently by source. A web attempt stores its form. An import has a
 * row for every delivered question. Telemetry reports the set at the start, but the server has
 * stored it only since 2026-12-11, and packages built before 2026-09-12 never sent it. Such a
 * passage proves only what was answered, so the number of presentations becomes a LOWER BOUND —
 * the screen says «не меньше» — and the passage stays out of the skip share.
 */
import { isSkip, type AnswerFact } from "./answers";
import type { ObservationSource } from "./observations";
import type { ResponseMatrix } from "./response-matrix";

/** A passage as this count sees it. */
export interface PresentedPassage {
  id: string;
  source: ObservationSource;
  finished: boolean;
  /** A level test shows the next question after an answer: what was answered is what was shown. */
  adaptive: boolean;
  /** Delivered question ids; `null` — the source did not keep them. */
  delivered: readonly string[] | null;
}

/** Counts of one question. */
export interface QuestionPresentation {
  /** Passages the question was delivered in; a lower bound when `unknownPassages` is positive. */
  presentations: number;
  /** Passages with an answer to it. */
  answers: number;
  /** Share of unanswered presentations, 0-100; `null` — no passage with a known set. */
  skipShare: number | null;
}

/** Counts of the whole selection. */
export interface PresentationCounts {
  byQuestion: Map<string, QuestionPresentation>;
  /** Finished passages whose delivered set is unknown. */
  unknownPassages: number;
}

/**
 * Delivered set of a web attempt.
 *
 * @param variantJson stored form of the attempt
 * @returns question ids, or `null` when the form has no sections (a level test or an empty record)
 */
export function deliveredOfWeb(variantJson: unknown): string[] | null {
  const sections = (variantJson as { sections?: Array<{ questionIds?: string[] }> } | null)?.sections;
  return Array.isArray(sections) ? sections.flatMap(section => section?.questionIds ?? []) : null;
}

/**
 * Count presentations, answers and skips of every question.
 *
 * @param passages passages of the selection
 * @param facts answers of those passages; an answer of any other passage is ignored
 * @returns counts by question and the number of passages with an unknown set
 */
export function countPresentations(
  passages: readonly PresentedPassage[],
  facts: readonly AnswerFact[],
): PresentationCounts {
  const rows = new Map<string, { seen: Set<string>; answered: Set<string> }>();
  for (const fact of facts) {
    const row = rows.get(fact.attemptId) ?? { seen: new Set<string>(), answered: new Set<string>() };
    row.seen.add(fact.questionId);
    if (!isSkip(fact)) row.answered.add(fact.questionId);
    rows.set(fact.attemptId, row);
  }

  const tally = new Map<string, { presentations: number; answers: number; known: number; skipped: number }>();
  let unknownPassages = 0;
  for (const passage of passages) {
    if (!passage.finished) continue;
    const row = rows.get(passage.id);
    const known = passage.adaptive || passage.source === "import" || passage.delivered !== null;
    if (!known) unknownPassages += 1;

    const shown = new Set<string>(row?.seen);
    if (!passage.adaptive) for (const questionId of passage.delivered ?? []) shown.add(questionId);
    for (const questionId of shown) {
      const entry = tally.get(questionId) ?? { presentations: 0, answers: 0, known: 0, skipped: 0 };
      const answered = row?.answered.has(questionId) ?? false;
      entry.presentations += 1;
      if (answered) entry.answers += 1;
      if (known) {
        entry.known += 1;
        if (!answered) entry.skipped += 1;
      }
      tally.set(questionId, entry);
    }
  }

  return {
    unknownPassages,
    byQuestion: new Map([...tally].map(([questionId, entry]) => [questionId, {
      presentations: entry.presentations,
      answers: entry.answers,
      skipShare: entry.known > 0 ? (entry.skipped / entry.known) * 100 : null,
    }])),
  };
}

/**
 * Counts of ONE question from the response matrix — for its own page and for the bank.
 *
 * The matrix already lists the whole form of a web attempt, skips included, so the set of a web
 * passage is known without being read again.
 *
 * @param questionId the question
 * @param matrix passages of the selection, their answers and the sets reported by telemetry
 * @param psychoHash edition to count; `undefined` — every edition. A set names the question, not
 *   its edition, so with an edition chosen only the passages that have an answer row count
 * @returns counts of the question and how many of its passages have an unknown set
 */
export function questionPresentation(
  questionId: string,
  matrix: ResponseMatrix,
  psychoHash?: string | null,
): QuestionPresentation & { unknownPassages: number } {
  const responses = matrix.responses.filter(r => r.questionId === questionId
    && r.outcome !== "missing"
    && (psychoHash === undefined || r.psychoHash === psychoHash));
  const own = new Set(responses.map(r => r.observationId));
  const passages = matrix.observations
    .filter(o => own.has(o.id) || (psychoHash === undefined && matrix.delivered.get(o.id)?.includes(questionId)))
    .map(o => ({
      id: o.id,
      source: o.source,
      finished: o.outcome !== "incomplete",
      adaptive: o.adaptive,
      delivered: o.source === "web" ? [] : matrix.delivered.get(o.id)?.filter(id => id === questionId) ?? null,
    }));
  const { byQuestion, unknownPassages } = countPresentations(passages, responses.map(r => ({
    questionId,
    attemptId: r.observationId,
    result: r.outcome as AnswerFact["result"],
    source: r.source,
    latencyMs: r.latencyMs,
    earnedPoints: r.score,
    possiblePoints: r.maxScore,
    answer: r.answer,
  })));
  return { ...(byQuestion.get(questionId) ?? { presentations: 0, answers: 0, skipShare: null }), unknownPassages };
}
