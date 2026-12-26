/**
 * @module server/services/sim/optimum-cache
 *
 * «Сценарий в ИС», step П4 (PLAN_sim_axes_scoring.md, П4-8): the optimum of a scenario question, searched
 * on the server once per question CONTENT and baked next to the question — into the package at build time
 * and into the question the web attempt delivers. The search walks up to 100 000 states a route
 * (`shared/sim/optimum`); it never runs in the participant's browser, and the server does not repeat it on
 * every delivery and every finish.
 *
 * The key is the question id plus a hash of its scenario, so an edited scenario — or a snapshot of an older
 * version of it — gets its own search. The cache is a small LRU: a scenario is a large object and only the
 * questions of the tests being taken right now are hot.
 */
import { createHash } from "node:crypto";
import { bakeOptimum, type BakedOptimum } from "@shared/sim/grade";
import { scenarioOf } from "@shared/sim/upgrade";

/** How many scenario contents the cache keeps. */
export const OPTIMUM_CACHE_LIMIT = 200;

const cache = new Map<string, BakedOptimum | null>();

/** The question fields the optimum depends on. */
export interface OptimumSource {
  id: string;
  dataJson: unknown;
}

/** Search hook, replaceable in tests to count searches. */
let search: (scenario: NonNullable<ReturnType<typeof scenarioOf>>) => BakedOptimum = bakeOptimum;

/**
 * The baked optimum of a scenario question.
 *
 * @param question The question row (live or from a snapshot).
 * @returns `null` when the question has no readable version 3 scenario, or the search failed.
 */
export function optimumForQuestion(question: OptimumSource): BakedOptimum | null {
  const scenario = scenarioOf(question.dataJson);
  if (!scenario) return null;
  const key = `${question.id}:${createHash("sha256").update(JSON.stringify(scenario)).digest("hex")}`;
  if (cache.has(key)) {
    const known = cache.get(key) ?? null;
    // LRU: a hit moves the entry to the newest end.
    cache.delete(key);
    cache.set(key, known);
    return known;
  }
  let baked: BakedOptimum | null;
  try {
    baked = search(scenario);
  } catch {
    baked = null;
  }
  cache.set(key, baked);
  while (cache.size > OPTIMUM_CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  return baked;
}

/** Test seam: empty the cache and, optionally, replace the search. */
export function resetOptimumCache(replacement?: typeof search): void {
  cache.clear();
  search = replacement ?? bakeOptimum;
}
