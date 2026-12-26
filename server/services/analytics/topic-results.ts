/**
 * @module server/services/analytics/topic-results
 * @description The result of every selected passage by topic and subtopic — the ONE source for the
 * test overview, the slices and the exported book.
 *
 * The three sources know different things (see `attempt-topics`), and the rules that bring them
 * together live here only:
 *
 * - unfinished and adaptive passages have no topic result at all: the first has no outcome yet, the
 *   outcome of the second is a level, not a share of points;
 * - a web attempt keeps the topic result the participant saw in the report, and its subtopics are
 *   folded from the stored question outcomes;
 * - an LMS passage is rebuilt from its answers with the test's prices and the threshold of the form
 *   it was DELIVERED (PRD-24);
 * - a delivered question without an answer brings its possible points and earns none. For telemetry
 *   this holds only where a missing row is known to mean a skip (`skippableOf`): packages with quick
 *   advance used to send no rows even for answered questions.
 *
 * Subtopics are the CURRENT tags of the question for every source, as in the share of correct
 * answers standing in the next column: the stored records of a web attempt would split a renamed
 * subtopic into two half-empty rows.
 */

import { thresholdPercentOf } from "@shared/breakdown/gate";
import type { Question } from "@shared/schema";

import { storage } from "../../storage";
import type { AnswerFact } from "./answers";
import {
  lmsQuestionLines,
  subtopicResults,
  topicResultsOfLines,
  webAttemptTopics,
  webQuestionLines,
  webTopicNames,
  webTopicRules,
  type AttemptTopicResult,
  type QuestionLine,
} from "./attempt-topics";
import type { Observation } from "./observations";
import { skippableOf, snapshotFacts, type SnapshotFacts } from "./response-matrix";
import { variantQuestionIds, type TestAnswerFacts } from "./test-answer-facts";

/** Result of one passage in one topic together with the topic's subtopics. */
export interface PassageTopicResult extends AttemptTopicResult {
  /** Section name stored with a web attempt; `null` — the source keeps none. */
  topicName: string | null;
  /**
   * The threshold the topic was judged by, as a percent of its possible points; `null` — nothing
   * was judged. Its subtopics are judged by the same percent (PRD-50 §16).
   */
  thresholdPercent: number | null;
  /** Subtopic (question tag) -> result judged by the threshold of its topic. */
  subtopics: ReadonlyMap<string, AttemptTopicResult>;
}

/** Topic results of one passage by topic id. */
export type PassageTopics = ReadonlyMap<string, PassageTopicResult>;

/** Lookup of topic results; `null` — the passage has none (unfinished, adaptive, unknown test). */
export type TopicResultsOf = (observation: Observation) => PassageTopics | null;

/** The parts of a web attempt its topic result is read from. */
export interface WebTopicSource {
  resultJson?: unknown;
  variantJson?: unknown;
}

/** Can the passage have a topic result at all? */
function hasTopicResult(o: Observation): boolean {
  return o.outcome !== "incomplete" && !o.adaptive && !!o.testId;
}

/** Group answer facts by passage. */
function byAttempt(facts: Iterable<AnswerFact>): Map<string, AnswerFact[]> {
  const out = new Map<string, AnswerFact[]>();
  for (const fact of facts) {
    const list = out.get(fact.attemptId);
    if (list) list.push(fact);
    else out.set(fact.attemptId, [fact]);
  }
  return out;
}

/**
 * The delivered questions whose missing answer counts as a zero.
 *
 * An import knows its delivered set from the export itself, where every delivered question has a
 * row, so the set is taken as is; telemetry goes through the rule of PRD-66 PA-12f.
 */
function countedDelivery(
  o: Observation,
  delivered: readonly string[] | undefined,
  snapshots: ReadonlyMap<string, SnapshotFacts>,
): readonly string[] | null {
  if (!delivered) return null;
  if (o.source === "import") return delivered;
  return skippableOf(o, snapshots.get(o.snapshotId ?? ""), delivered)?.questionIds ?? null;
}

/**
 * Build the topic results of a selection.
 *
 * @param observed the selected passages
 * @param webById web attempts of the selection by id
 * @param answersByTest answer facts and test references per test; the references must come from
 *   `loadTestAnswerFacts` called with the same web attempts, otherwise their questions are unknown
 * @returns a lookup: passage -> topic id -> result
 */
export async function loadTopicResults(
  observed: readonly Observation[],
  webById: ReadonlyMap<string, WebTopicSource>,
  answersByTest: ReadonlyMap<string, { data: TestAnswerFacts; facts: readonly AnswerFact[] }>,
): Promise<TopicResultsOf> {
  const lmsRuns = observed.filter(o => hasTopicResult(o) && o.source !== "web");
  const factsByAttempt = byAttempt([...answersByTest.values()].flatMap(({ facts }) => facts));

  const delivered = lmsRuns.length > 0
    ? await storage.selectDeliveredQuestionIds(lmsRuns.map(o => o.id))
    : new Map<string, string[]>();
  // Published snapshots are heavy: they are read only for the telemetry whose delivery is known.
  const snapshots = await snapshotFacts(
    lmsRuns.filter(o => o.source === "telemetry" && delivered.has(o.id)),
  );

  // A question delivered but never answered by anyone is not among the answer references yet.
  const known = new Set([...answersByTest.values()].flatMap(({ data }) => [...data.questionById.keys()]));
  const missing = [...new Set([...delivered.values()].flat())].filter(id => !known.has(id));
  const extra = new Map<string, Question>(
    missing.length > 0 ? (await storage.getQuestionsByIds(missing)).map(q => [q.id, q] as const) : [],
  );

  const compute = (o: Observation): PassageTopics | null => {
    const data = hasTopicResult(o) ? answersByTest.get(o.testId!)?.data : undefined;
    if (!data) return null;

    const web = o.source === "web" ? webById.get(o.id) : undefined;
    const facts = factsByAttempt.get(o.id) ?? [];
    const questionOf = (id: string) => data.questionById.get(id) ?? extra.get(id);
    // The section of the test, not the bank topic: a scenario item keeps its own threshold and the
    // key a web attempt stores its result under.
    const topicOf = (id: string) => {
      const question = questionOf(id);
      return question ? data.sectionOf(question) : null;
    };
    const priceOf = (id: string) => {
      const question = questionOf(id);
      return question ? data.pointsOf(question) : null;
    };

    const lines: QuestionLine[] = webQuestionLines(web?.resultJson) ?? lmsQuestionLines({
      facts,
      delivered: o.source === "web"
        ? variantQuestionIds(web?.variantJson)
        : countedDelivery(o, delivered.get(o.id), snapshots),
      priceOf,
    });

    // The threshold a web attempt was judged by is stored with it: an edit of the test after the
    // passage must not judge the subtopics by another number than the topic above them.
    const storedRules = webTopicRules(web?.resultJson);
    const ruleOf = (topicId: string) => storedRules.has(topicId)
      ? storedRules.get(topicId)!
      : data.topicRuleOf(topicId, o.forms?.[topicId] ?? null);

    const storedNames = webTopicNames(web?.resultJson);
    const stored = webAttemptTopics(web?.resultJson);
    const topics = stored.size > 0 ? stored : topicResultsOfLines(lines, topicOf, ruleOf);

    const out = new Map<string, PassageTopicResult>();
    for (const [topicId, topic] of topics) {
      const subtopics = subtopicResults(
        lines.filter(line => topicOf(line.questionId) === topicId),
        id => questionOf(id)?.tags ?? [],
        // A web topic without a verdict was not judged at all — its subtopics are not either.
        stored.size > 0 && topic.passed === null ? null : ruleOf(topicId),
        topic.possible,
      );
      // PRD-50 FR-53: with the gate on, a failed subtopic fails its topic. A stored web verdict
      // already accounts for it.
      const gated = stored.size === 0 && data.subtopicGate && topic.passed === true
        && [...subtopics.values()].some(subtopic => subtopic.passed === false);
      out.set(topicId, {
        ...topic,
        topicName: storedNames.get(topicId) ?? null,
        passed: gated ? false : topic.passed,
        thresholdPercent: topic.passed === null ? null : thresholdPercentOf(ruleOf(topicId), topic.possible),
        subtopics,
      });
    }
    return out;
  };

  const cache = new Map<string, PassageTopics | null>();
  return (o: Observation) => {
    if (!cache.has(o.id)) cache.set(o.id, compute(o));
    return cache.get(o.id) ?? null;
  };
}
