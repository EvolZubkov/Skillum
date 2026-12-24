/**
 * @module features/tests/editor/__tests__/return-term-hint.test
 * @description PRD-74: the hint under «Срок возврата, часов» spells long terms out in days, the
 * way the test time limit does, so a term typed as 72 reads back as «3 суток».
 */
import { describe, expect, it } from "vitest";
import { describeReturnTerm } from "../return-term-hint";

describe("describeReturnTerm", () => {
  it("says nothing for less than a day: the line would only repeat the field", () => {
    expect(describeReturnTerm(1)).toBeNull();
    expect(describeReturnTerm(23)).toBeNull();
  });

  it("spells whole days with the right form of «сутки»", () => {
    expect(describeReturnTerm(24)).toBe("1 сутки");
    expect(describeReturnTerm(48)).toBe("2 суток");
    expect(describeReturnTerm(72)).toBe("3 суток");
    expect(describeReturnTerm(120)).toBe("5 суток");
    expect(describeReturnTerm(24 * 11)).toBe("11 суток");
    expect(describeReturnTerm(24 * 21)).toBe("21 сутки");
    expect(describeReturnTerm(8760)).toBe("365 суток");
  });

  it("adds the leftover hours", () => {
    expect(describeReturnTerm(36)).toBe("1 сутки 12 ч");
    expect(describeReturnTerm(73)).toBe("3 суток 1 ч");
  });

  it("is silent for a value that is not a legal term", () => {
    expect(describeReturnTerm(0)).toBeNull();
    expect(describeReturnTerm(Number.NaN)).toBeNull();
  });
});
