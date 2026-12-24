/**
 * @module tests/return-term
 * @description PRD-74: the pure arithmetic of the attempt return term. One module serves the
 * server and the web client; the SCORM runtime repeats the same one-line comparison in ES5, so
 * these boundary values are the parity contract between the two copies.
 */
import { describe, it, expect } from "vitest";
import {
  RETURN_TERM_MIN_HOURS,
  RETURN_TERM_MAX_HOURS,
  isReturnTermValid,
  isReturnTermExpired,
} from "@shared/attempt/return-term";

const HOUR = 60 * 60 * 1000;

describe("isReturnTermValid", () => {
  it("accepts the bounds and whole values between them", () => {
    expect(RETURN_TERM_MIN_HOURS).toBe(1);
    expect(RETURN_TERM_MAX_HOURS).toBe(8760);
    expect(isReturnTermValid(1)).toBe(true);
    expect(isReturnTermValid(72)).toBe(true);
    expect(isReturnTermValid(8760)).toBe(true);
  });

  it("rejects out-of-range, fractional and non-numeric values", () => {
    expect(isReturnTermValid(0)).toBe(false);
    expect(isReturnTermValid(-5)).toBe(false);
    expect(isReturnTermValid(8761)).toBe(false);
    expect(isReturnTermValid(9000)).toBe(false);
    expect(isReturnTermValid(1.5)).toBe(false);
    expect(isReturnTermValid(Number.NaN)).toBe(false);
    expect(isReturnTermValid(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isReturnTermValid("72")).toBe(false);
    expect(isReturnTermValid(null)).toBe(false);
    expect(isReturnTermValid(undefined)).toBe(false);
  });
});

describe("isReturnTermExpired", () => {
  const now = Date.parse("2026-12-10T12:00:00.000Z");

  it("is never expired without a term", () => {
    expect(isReturnTermExpired("2020-01-01T00:00:00.000Z", now, null)).toBe(false);
    expect(isReturnTermExpired("2020-01-01T00:00:00.000Z", now, undefined)).toBe(false);
  });

  it("is never expired when the last activity is unknown or unreadable", () => {
    expect(isReturnTermExpired(null, now, 24)).toBe(false);
    expect(isReturnTermExpired(undefined, now, 24)).toBe(false);
    expect(isReturnTermExpired("not a date", now, 24)).toBe(false);
  });

  it("is not expired exactly at the term, expired one millisecond later", () => {
    const atTerm = new Date(now - 24 * HOUR).toISOString();
    const justPast = new Date(now - 24 * HOUR - 1).toISOString();
    expect(isReturnTermExpired(atTerm, now, 24)).toBe(false);
    expect(isReturnTermExpired(justPast, now, 24)).toBe(true);
  });

  it("accepts a Date or epoch milliseconds as the last activity", () => {
    const old = now - 100 * HOUR;
    expect(isReturnTermExpired(new Date(old), now, 72)).toBe(true);
    expect(isReturnTermExpired(old, now, 72)).toBe(true);
    expect(isReturnTermExpired(now - 10 * HOUR, now, 72)).toBe(false);
  });

  it("is not expired when the activity lies in the future (clock skew)", () => {
    expect(isReturnTermExpired(now + 5 * HOUR, now, 1)).toBe(false);
  });
});
