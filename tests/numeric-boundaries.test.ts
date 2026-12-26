/**
 * @module tests/numeric-boundaries
 * @description Exact boundaries of every comparison of computed numbers. Percents and points are fractional: 29 of 50
 * is 57.99999999999999, 0.1 + 0.2 is 0.30000000000000004. Each rule is checked where a raw `>=` or `===` gives the
 * wrong answer, and next to it, where a REAL difference must stay a difference. The package twins run with the real
 * `TBTemplate` bundle — the one a package ships — so a missing export fails here and not in an LMS.
 *
 * @vitest-environment node
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildSharedRuntimeBundle } from "../server/scorm/builders/shared-runtime";
import { summariseIndicators } from "../server/services/analytics/indicator-profile";
import { reviewFlags } from "../server/services/analytics/question-review";
import { pickAttemptIds } from "../shared/analytics/attempt-pick";
import { computeResultVariables, evaluate, parse, type ResultVariableSpec } from "../shared/formula";
import { compareNumbers, fallsBelow, reachesThreshold, sameNumber, withinRange } from "../shared/numeric/tolerance";
import { computeScales, type MeasurementSpec, type ScaleSpec } from "../shared/scales/engine";
import { findBand } from "../shared/scales/interpretation";
import { checkPassRule } from "../shared/scoring/pass-rule";
import { efficiency } from "../shared/sim/analysis";
import { stepLimit } from "../shared/sim/grade-view";
import { LEVEL_SCHEMES } from "../shared/template/level-ramp";

/** 58 % as the engine computes it: 29 of 50. */
const P58 = (29 / 50) * 100;
/** 0.3 as a sum of two contributions. */
const S03 = 0.1 + 0.2;

const read = (path: string) => readFileSync(resolve(process.cwd(), "server/scorm/template/app", path), "utf8");

/* eslint-disable @typescript-eslint/no-explicit-any */
let pkg: { FormulaDSL: any; ScaleEngine: any; TBRunState: any; TBTemplate: any };

beforeAll(async () => {
  const bundle = await buildSharedRuntimeBundle();
  const parts = [bundle, read("utils/qtype.js"), read("dsl/formula.js"), read("scales/engine.js"), read("utils/scorm/runState.js")];
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  pkg = new Function(`${parts.join("\n;")}\n;return { FormulaDSL, ScaleEngine, TBRunState, TBTemplate };`)();
}, 60_000);

const context = (over: Record<string, unknown> = {}) => ({
  percent: P58, score: S03, topics: {}, topicsByName: {}, tags: {}, scales: {}, sections: {}, vars: {}, ...over,
}) as any;

const scale = (normalized: number) => ({ raw: normalized, normalized, percent: 0, level: "", label: "", hasValue: true });

describe("the numbers themselves", () => {
  it("the samples do lose the last digits — otherwise the file checks nothing", () => {
    expect(P58).toBeLessThan(58);
    expect(S03).toBeGreaterThan(0.3);
  });

  it("`>=` and `<` never agree and never both fail", () => {
    for (const [a, b] of [[P58, 58], [S03, 0.3], [57.9, 58], [58.1, 58], [-1, 0], [0, 0]]) {
      expect(reachesThreshold(a, b)).toBe(!fallsBelow(a, b));
    }
  });

  it("a real difference stays a difference", () => {
    expect(reachesThreshold(57.999, 58)).toBe(false);
    expect(sameNumber(57.999, 58)).toBe(false);
    expect(compareNumbers(57.999, 58)).toBeLessThan(0);
    expect(withinRange(0.3001, 0, 0.3)).toBe(false);
  });

  it("infinities are equal to themselves, NaN to nothing", () => {
    expect(compareNumbers(-Infinity, -Infinity)).toBe(0);
    expect(compareNumbers(-Infinity, 1)).toBeLessThan(0);
    expect(sameNumber(NaN, NaN)).toBe(false);
  });
});

describe("formulas of indicators, web and package", () => {
  const cases: Array<[string, unknown]> = [
    ["percent >= 58", true], ["percent < 58", false], ["percent = 58", true], ["percent != 58", false],
    ["percent > 58", false], ["percent <= 58", true], ["58 <= percent", true], ["58 > percent", false],
    ["score > 0.3", false], ["score <= 0.3", true], ["score = 0.3", true], ["score >= 0.3", true], ["score < 0.3", false],
    ["percent >= 58.01", false], ["percent > 57.99", true], ["percent = 57.99", false],
    ['IF(score - 0.3, "есть", "нет")', "нет"], ["10 / (score - 0.3)", 0],
    ['IF(percent >= 58, "сдан", "не сдан")', "сдан"],
  ];
  it.each(cases)("%s → %s", (formula, expected) => {
    expect(evaluate(parse(formula), context())).toEqual(expected);
    expect(pkg.FormulaDSL.evaluate(formula, context())).toEqual(expected);
  });

  it("every whole percent of every total up to 100 is judged like the pass mark of the test", () => {
    for (let total = 1; total <= 100; total += 1) {
      for (let earned = 0; earned <= total; earned += 1) {
        if ((earned * 100) % total !== 0) continue;
        const percent = (earned / total) * 100;
        const mark = (earned * 100) / total;
        const formula = `percent >= ${mark}`;
        const verdict = checkPassRule({ type: "percent", value: mark }, percent, earned);
        expect(verdict).toBe(true);
        expect(evaluate(parse(formula), context({ percent })), `${earned}/${total}`).toBe(verdict);
        expect(pkg.FormulaDSL.evaluate(formula, context({ percent })), `package ${earned}/${total}`).toBe(verdict);
      }
    }
  });

  it("an indicator that controls the status gives «passed» exactly at the boundary", () => {
    const vars = [{ name: "ok", type: "boolean", formula: "percent >= 58", controlsStatus: "success" }] as ResultVariableSpec[];
    expect(computeResultVariables(vars, context()).status).toEqual({ success: true });
    expect(pkg.FormulaDSL.computeResultVariables(vars, context()).status).toEqual({ success: true });
  });
});

describe("rank and top group of scales, web and package", () => {
  const scales = { b: scale(0.3), a: scale(S03), c: scale(0.1) };
  const ctx = () => context({ scales, scaleOrder: ["b", "a", "c"] });
  it.each<[string, unknown]>([
    ['topScale(["a","b","c"], 1).key', "b"],
    ['topScale(["a","b","c"], 1).tiedCount', 2],
    ['topScale(["a","b","c"], 2).key', "a"],
  ])("%s → %s: equal scales share the place, the author's order decides", (formula, expected) => {
    expect(evaluate(parse(formula), ctx())).toEqual(expected);
    expect(pkg.FormulaDSL.evaluate(formula, ctx())).toEqual(expected);
  });

  it("the margin is counted to the next different value, not to a rounding error", () => {
    const formula = 'topScale(["a","b","c"], 1).margin';
    expect(evaluate(parse(formula), ctx())).toBeCloseTo(0.2, 9);
    expect(pkg.FormulaDSL.evaluate(formula, ctx())).toBeCloseTo(0.2, 9);
  });

  it("a scale behind the leader exactly by the threshold belongs to the top group", () => {
    const formula = 'topGroup(["x","y"], 0.1).code';
    const near = context({ scales: { x: scale(0.8), y: scale(0.7) }, scaleOrder: ["x", "y"] });
    const at = context({ scales: { x: scale(S03), y: scale(0.2) }, scaleOrder: ["x", "y"] });
    for (const c of [near, at]) {
      expect(evaluate(parse(formula), c)).toBe("x+y");
      expect(pkg.FormulaDSL.evaluate(formula, c)).toBe("x+y");
    }
  });
});

describe("levels of scales and indicators", () => {
  const bands = [
    { min: 0, max: 0.3, level: "low", label: "Низкий" },
    { min: 0.4, max: 1, level: "high", label: "Высокий" },
  ];
  const specs = [{ key: "s", aggregation: "sum", normalization: "none", direction: "direct", bands }] as ScaleSpec[];
  const measurement = (questionId: string, value: number): MeasurementSpec =>
    ({ questionId, scaleKey: "s", sourceType: "question", sourceKey: null, value, weight: 1 });
  const answers = { q1: 0, q2: 0 };
  const types = { q1: "single", q2: "single" } as const;

  it.each([[0.1, 0.2, "low"], [0.3, 0.1, "high"], [0.2, 0.15, ""]])("a sum %s + %s is on the level «%s» on both hosts", (x, y, level) => {
    const measurements = [measurement("q1", x), measurement("q2", y)];
    expect(computeScales(specs, measurements, answers, types, {}).values.s.level).toBe(level);
    expect(pkg.ScaleEngine.computeScales(specs, measurements, answers, types, {}).values.s.level).toBe(level);
  });

  it("the level printed on the results screen and in analytics is found by the same rule", () => {
    const own = [{ min: 0, max: 57, level: "low" }, { min: 58, max: 100, level: "high" }] as any;
    expect(findBand(own, P58)?.level).toBe("high");
    expect(findBand(own, 57.5)).toBeNull();
  });
});

describe("scenario: the efficiency threshold", () => {
  it("a run with exactly the allowed number of steps is never below the threshold", () => {
    let checked = 0;
    for (let rating = 5; rating <= 100; rating += 5) {
      for (let threshold = 5; threshold <= 100; threshold += 5) {
        for (let best = 1; best <= 30; best += 1) {
          if ((rating * best) % threshold !== 0) continue;
          const cost = (rating * best) / threshold;
          if (cost < best) continue;
          checked += 1;
          const judged = efficiency(cost, best, { rating: rating / 100, cost: best }, undefined)!;
          expect(fallsBelow(judged, threshold / 100), `${rating}/${threshold}/${best}`).toBe(false);
          expect(stepLimit(rating / 100, best, threshold / 100)).toBe(cost);
          const longer = efficiency(cost + 1, best, { rating: rating / 100, cost: best }, undefined)!;
          expect(fallsBelow(longer, threshold / 100)).toBe(true);
        }
      }
    }
    expect(checked).toBeGreaterThan(500);
  });
});

describe("the best of equal attempts", () => {
  it("package: equal results are a tie and the later attempt wins (FR-04)", () => {
    const early = { n: 1, pc: 58, at: "2026-08-01T10:00:00.000Z" };
    const late = { n: 2, pc: P58, at: "2026-08-02T10:00:00.000Z" };
    expect(pkg.TBRunState.pickBest(early, late).n).toBe(2);
    expect(pkg.TBRunState.pickBest(early, { ...late, pc: 57 }).n).toBe(1);
  });

  it("analytics: equal results are a tie and the earlier attempt wins", () => {
    const attempt = (id: string, percent: number, day: number) =>
      ({ id, testId: "t", participantId: "p", percent, at: new Date(2026, 7, day) }) as any;
    const pick = (...list: any[]) => [...pickAttemptIds(list, "best")!];
    expect(pick(attempt("early", P58, 1), attempt("late", 58, 2))).toEqual(["early"]);
    expect(pick(attempt("early", 57, 1), attempt("late", 58, 2))).toEqual(["late"]);
  });
});

describe("signals and columns of analytics", () => {
  it("a question answered correctly by exactly 40 % is hard", () => {
    const question = { questionId: "q", gradedAnswers: 50, correctPercent: 40.00000000000001,
      exposurePercent: 49.99999999999999, latencyMedianMs: null, latencySampleSize: 0 };
    expect(reviewFlags(question, { minObservations: 10 }).map((flag) => flag.kind)).toEqual(["hard-and-frequent"]);
    expect(reviewFlags({ ...question, correctPercent: 40.1 }, { minObservations: 10 })).toEqual([]);
  });

  it("an indicator value on the boundary of two columns stands in the upper one", () => {
    const indicator = { name: "i", label: "И", type: "number", sortOrder: 0, configJson: { domainMin: 0, domainMax: 1 } };
    const rows = [0.7999999999999999, 0.85].map((i, n) => ({ attemptId: `a${n}`, source: "web" as const, values: { i } }));
    const [profile] = summariseIndicators(rows, [indicator] as any, { ramp: LEVEL_SCHEMES.traffic }) as any[];
    expect(profile.histogram.map((bin: any) => bin.count)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 2, 0]);
  });
});
