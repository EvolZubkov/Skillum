/**
 * @module tests/scoring-pass-rule
 * @description PRD-10 Stage 5 (FR-10): the section/topic "count" pass rule is compared against the section score
 * Σs (earned points), not the number of fully-correct questions; the `percent` rule runs on the graded percent.
 * Both hosts call the ONE shared `checkPassRule` (the package gets it as `TBTemplate.checkPassRule`).
 */
import { describe, it, expect } from "vitest";
import { checkPassRule } from "../shared/scoring/pass-rule";

describe("checkPassRule — PRD-10 FR-10", () => {
  it("no rule => passes", () => {
    expect(checkPassRule(null, 0, 0)).toBe(true);
  });

  it("percent rule compares the graded percent", () => {
    expect(checkPassRule({ type: "percent", value: 60 }, 60, 0)).toBe(true);
    expect(checkPassRule({ type: "percent", value: 60 }, 59.9, 99)).toBe(false);
  });

  it("count rule compares Σs (earned points), not the question count", () => {
    // 3 points from a single heavy question clears "count >= 2".
    expect(checkPassRule({ type: "count", value: 2 }, 0, 3)).toBe(true);
    expect(checkPassRule({ type: "count", value: 2 }, 0, 1)).toBe(false);
  });

  it("partial credit counts toward the count threshold", () => {
    expect(checkPassRule({ type: "count", value: 2 }, 0, 2.5)).toBe(true);
    expect(checkPassRule({ type: "count", value: 2 }, 0, 1.5)).toBe(false);
  });

  it("legacy exact + 1pt/question (Σs == correct count) is unchanged", () => {
    expect(checkPassRule({ type: "count", value: 2 }, 0, 2)).toBe(true);
    expect(checkPassRule({ type: "count", value: 2 }, 0, 1)).toBe(false);
  });
});
