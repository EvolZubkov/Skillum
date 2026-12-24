/**
 * @module server/services/analytics/attempt-selection
 * @description PRD-66 FR-51, FR-54b: the order in which the filter conditions and the attempt
 * rule are applied.
 *
 * Owner's decision of 2026-12-11 (Р3): first the conditions that name WHICH passages are looked
 * at (period, source, group, organisation, version, variant), then the choice of one attempt per
 * participant, and only then the conditions on the RESULT of the chosen attempt — the outcome
 * and «ошиблись на вопросе».
 *
 * The order is not a detail. Applied before the choice, «Не сдал» together with «первая попытка»
 * would pick the first attempt among the FAILED ones and show the second attempt of a person who
 * had passed at once.
 *
 * `loadObservations` follows this order for every screen and file; the pieces live here so that a
 * reader who has to split the passages BEFORE the choice (a breakdown by an axis) keeps the same
 * order instead of inventing one. The module is pure.
 */
import { pickAttemptIds, type AttemptCandidate, type AttemptPick } from "@shared/analytics/attempt-pick";

import type { Observation, ObservationFilter } from "./observations";

/**
 * A passage as the attempt rule sees it.
 *
 * @param observation passage of any source
 */
export function candidateOf(observation: Observation): AttemptCandidate {
  return {
    id: observation.id,
    testId: observation.testId,
    participantId: observation.participantId,
    at: observation.startedAt.getTime(),
    percent: observation.percent,
    reportedAttempt: observation.reportedAttempt ?? null,
  };
}

/**
 * Passages the rule keeps, by identifiers.
 *
 * @param observations passages the attempt is chosen from — every one, unfinished and without
 *   answers included
 * @param attempts the rule
 * @returns the kept identifiers, or `null` when every attempt is kept
 */
export function pickedIdsOf(observations: readonly Observation[], attempts: AttemptPick): Set<string> | null {
  return pickAttemptIds(observations.map(candidateOf), attempts);
}

/**
 * The filter that names the passages an attempt is chosen from: without the rule itself and
 * without the conditions on the result.
 *
 * @param filter conditions of the page
 */
export function poolFilterOf(filter: ObservationFilter): ObservationFilter {
  const { attempts: _attempts, outcomes: _outcomes, wrongQuestionIds: _wrongQuestionIds, ...rest } = filter;
  return rest;
}
