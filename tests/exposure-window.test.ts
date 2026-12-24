/**
 * @module tests/exposure-window
 * @description PRD-55 FR-05a: the exposure window starts on the first day of a month, like the
 * buckets of the delivery counter. A window that starts mid-month takes the whole first bucket
 * into the numerator and only a part of its passages into the denominator, and the share of a
 * question everybody saw goes above 100 %.
 */
import { describe, expect, it } from "vitest";
import { exposureWindowStart } from "../server/utils/exposure-window";

/** Local calendar date: the buckets are built from local components too. */
const ymd = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getMilliseconds()];

describe("exposureWindowStart", () => {
  it("starts at midnight of the first day of the month", () => {
    expect(ymd(exposureWindowStart(new Date(2026, 11, 11, 19, 18), 12))).toEqual([2025, 12, 1, 0, 0, 0]);
  });

  it("does not skip a short month when today is the 31st", () => {
    // Plain `setMonth` turns 31 August minus 6 months into 3 March and loses February.
    expect(ymd(exposureWindowStart(new Date(2026, 7, 31), 6))).toEqual([2026, 2, 1, 0, 0, 0]);
  });

  it("leaves the passed date untouched", () => {
    const now = new Date(2026, 11, 11);
    exposureWindowStart(now, 12);
    expect(now).toEqual(new Date(2026, 11, 11));
  });
});
