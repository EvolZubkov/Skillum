/**
 * @module shared/analytics/__tests__/spread
 * @description Summary of a distribution for the box plot (owner's plan of 2026-12-11, 2.3).
 *
 * The reference is Excel: the customer checks the numbers against the exported book, so the
 * quartiles must equal `QUARTILE.INC` («КВАРТИЛЬ.ВКЛ»).
 */
import { describe, expect, it } from "vitest";

import { summariseSpread } from "../spread";

describe("summariseSpread", () => {
  it("gives the quartiles Excel gives", () => {
    expect(summariseSpread([1, 2, 3, 4])).toEqual({
      n: 4, min: 1, q1: 1.75, median: 2.5, mean: 2.5, q3: 3.25, max: 4,
      whiskerLow: 1, whiskerHigh: 4, outliers: [],
    });
  });

  it("has nothing to say about an empty selection", () => {
    expect(summariseSpread([])).toBeNull();
  });

  it("collapses to the only value", () => {
    expect(summariseSpread([70])).toEqual({
      n: 1, min: 70, q1: 70, median: 70, mean: 70, q3: 70, max: 70,
      whiskerLow: 70, whiskerHigh: 70, outliers: [],
    });
  });

  it("does not depend on the order and leaves the input alone", () => {
    const values = [4, 1, 3, 2];
    expect(summariseSpread(values)).toEqual(summariseSpread([1, 2, 3, 4]));
    expect(values).toEqual([4, 1, 3, 2]);
  });

  it("stops the whisker at the last observed value inside 1.5 IQR", () => {
    // Q1 52.5, Q3 62.5, IQR 10: the fence is 37.5, the nearest observed value above it is 50.
    const spread = summariseSpread([10, 50, 55, 60, 60, 65, 70])!;
    expect(spread).toMatchObject({ min: 10, q1: 52.5, median: 60, q3: 62.5, whiskerLow: 50, whiskerHigh: 70 });
    expect(spread.outliers).toEqual([{ value: 10, count: 1 }]);
  });

  it("folds equal outliers into one record and sorts them", () => {
    const spread = summariseSpread([100, 10, 10, 50, 51, 52, 53, 54, 55, 56, 57])!;
    expect(spread.outliers).toEqual([{ value: 10, count: 2 }, { value: 100, count: 1 }]);
    expect(spread.n).toBe(11);
  });

  it("squeezes the box into a line when most results are equal; the rest are outliers", () => {
    expect(summariseSpread([80, 80, 80, 80, 80, 80, 100])).toMatchObject({
      q1: 80, median: 80, q3: 80, whiskerLow: 80, whiskerHigh: 80, outliers: [{ value: 100, count: 1 }],
    });
  });
});
