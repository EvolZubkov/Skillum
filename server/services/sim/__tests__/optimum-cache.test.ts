/**
 * @module server/services/sim/__tests__/optimum-cache
 * @description Step П4 (П4-8): the optimum of a scenario question is searched once per content, a changed
 * scenario is searched again, the cache keeps at most {@link OPTIMUM_CACHE_LIMIT} contents, and a question
 * without a readable scenario has no optimum.
 */
import { afterEach, describe, it, expect, vi } from "vitest";
import { bakeOptimum } from "@shared/sim/grade";
import { OPTIMUM_CACHE_LIMIT, optimumForQuestion, resetOptimumCache } from "../optimum-cache";
import { REFERENCE_SCENARIO } from "../../../../tests/helpers/sim-runs";

const question = (id: string, title = "Регистрация") => ({
  id,
  dataJson: { scenario: { ...REFERENCE_SCENARIO, meta: { ...REFERENCE_SCENARIO.meta, title } } },
});

afterEach(() => resetOptimumCache());

describe("оптимум вопроса-сценария", () => {
  it("поиск — один раз на содержание", () => {
    const search = vi.fn(bakeOptimum);
    resetOptimumCache(search);
    const first = optimumForQuestion(question("q1"));
    const again = optimumForQuestion(question("q1"));
    expect(search).toHaveBeenCalledTimes(1);
    expect(again).toBe(first);
    expect(first?.[REFERENCE_SCENARIO.variants[0].id]).toMatchObject({ best: 8.5 });
  });

  it("изменённый сценарий ищется заново", () => {
    const search = vi.fn(() => ({}));
    resetOptimumCache(search);
    optimumForQuestion(question("q1", "А"));
    optimumForQuestion(question("q1", "Б"));
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("кэш держит не больше предела, вытесняет самый старый", () => {
    const search = vi.fn(() => ({}));
    resetOptimumCache(search);
    for (let i = 0; i <= OPTIMUM_CACHE_LIMIT; i += 1) optimumForQuestion(question(`q${i}`));
    expect(search).toHaveBeenCalledTimes(OPTIMUM_CACHE_LIMIT + 1);
    optimumForQuestion(question(`q${OPTIMUM_CACHE_LIMIT}`));
    expect(search).toHaveBeenCalledTimes(OPTIMUM_CACHE_LIMIT + 1);
    optimumForQuestion(question("q0"));
    expect(search).toHaveBeenCalledTimes(OPTIMUM_CACHE_LIMIT + 2);
  });

  it("нет сценария или поиск упал — оптимума нет", () => {
    expect(optimumForQuestion({ id: "x", dataJson: {} })).toBeNull();
    resetOptimumCache(() => { throw new Error("limit"); });
    expect(optimumForQuestion(question("q1"))).toBeNull();
  });
});
