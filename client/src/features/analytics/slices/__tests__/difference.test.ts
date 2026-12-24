/**
 * @module features/analytics/slices/__tests__/difference
 * @description PRD-56 FR-07: the arithmetic of the comparison — differences, the range of medians,
 * the steps of the colour, and the colour that stays with a slice while it is selected.
 */
import { describe, expect, it } from "vitest";
import { summariseSpread } from "@shared/analytics/spread";

import { assignTones, differenceLevel, differenceOf, medianRange } from "../difference";

/** Summary of `n` equal results, with the given mean moved by one far result when asked. */
const spread = (value: number, n = 10) => summariseSpread(Array(n).fill(value));
/** Median 50, mean 60. */
const skewed = summariseSpread([50, 50, 50, 50, 50, 50, 50, 50, 100, 100])!;

describe("differenceOf", () => {
  it("is the column minus the row: the opposite cells differ by sign alone", () => {
    expect(differenceOf(spread(80), spread(70), "mean", 10)).toBe(10);
    expect(differenceOf(spread(70), spread(80), "mean", 10)).toBe(-10);
  });

  it("takes the measure it was asked for", () => {
    expect(differenceOf(skewed, spread(50), "mean", 10)).toBe(10);
    expect(differenceOf(skewed, spread(50), "median", 10)).toBe(0);
  });

  it("does not exist while either side is below the minimum of observations", () => {
    expect(differenceOf(spread(80, 9), spread(70), "mean", 10)).toBeNull();
    expect(differenceOf(spread(80), null, "mean", 10)).toBeNull();
  });
});

describe("differenceLevel", () => {
  it("steps at 5, 10 and 20 per cent of the scale, either sign", () => {
    expect([4.9, 5, 9.9, 10, 19.9, 20, 70].map(value => differenceLevel(value, 100))).toEqual([0, 1, 1, 2, 2, 3, 3]);
    expect([-4.9, -5, -10, -20].map(value => differenceLevel(value, 100))).toEqual([0, 1, 2, 3]);
  });

  it("counts points from the maximum of the row", () => {
    expect([0.9, 1, 2, 4].map(value => differenceLevel(value, 20))).toEqual([0, 1, 2, 3]);
    expect(differenceLevel(0.3, 6)).toBe(1);
  });

  it("agrees with the printed number: 4,96 is printed as 5", () => {
    expect(differenceLevel(4.96, 100)).toBe(1);
  });

  it("has no colour on a scale of zero", () => {
    expect(differenceLevel(1, 0)).toBe(0);
  });
});

describe("medianRange", () => {
  it("is the largest median minus the smallest among the slices with enough passages", () => {
    expect(medianRange([spread(80), spread(55), spread(70), spread(10, 9)], 10)).toBe(25);
  });

  it("needs two such slices", () => {
    expect(medianRange([spread(80), spread(10, 9), null], 10)).toBeNull();
  });
});

describe("assignTones", () => {
  it("gives the colours in order", () => {
    expect([...assignTones(new Map(), ["a", "b"])]).toEqual([["a", 1], ["b", 2]]);
  });

  it("keeps the colour of a slice when its neighbour leaves, and gives the freed one to the next", () => {
    const three = assignTones(new Map(), ["a", "b", "c"]);
    const two = assignTones(three, ["b", "c"]);
    expect([...two]).toEqual([["b", 2], ["c", 3]]);
    expect([...assignTones(two, ["b", "c", "d"])]).toEqual([["b", 2], ["c", 3], ["d", 1]]);
  });
});
