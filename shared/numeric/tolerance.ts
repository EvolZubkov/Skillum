/**
 * @module shared/numeric/tolerance
 * @description The ONE comparison of computed fractional numbers — percents, points, scale values — with a boundary
 * or with each other, for the server, the client and the SCORM package (`TBTemplate`).
 *
 * Binary fractions lose the last digits: 29 of 50 is 57.99999999999999 %, 0.1 + 0.2 is 0.30000000000000004. A raw
 * `>=`, `<` or `===` then disagrees with the number the reader sees. The tolerance belongs to the COMPARISON: the
 * stored values are never rounded. Counts, indexes and timestamps are whole and are compared directly.
 *
 * `reachesThreshold(a, b)` and `fallsBelow(a, b)` always answer the opposite of each other for real numbers, so
 * `>=` and `<` can never both hold or both fail.
 */

/** A difference below this is a floating point error, not a difference of results. */
export const TOLERANCE = 1e-9;

/**
 * `value >= threshold`: a value exactly at the threshold reaches it whatever the arithmetic lost.
 *
 * @param value the computed number
 * @param threshold the boundary in the same unit
 */
export function reachesThreshold(value: number, threshold: number): boolean {
  return value >= threshold - TOLERANCE;
}

/**
 * `value < threshold`: a value exactly at the threshold is not below it.
 *
 * @param value the computed number
 * @param threshold the boundary in the same unit
 */
export function fallsBelow(value: number, threshold: number): boolean {
  return value < threshold - TOLERANCE;
}

/**
 * `a === b` for computed numbers. Infinities are equal to themselves; `NaN` equals nothing.
 *
 * @param a the first number
 * @param b the second number
 */
export function sameNumber(a: number, b: number): boolean {
  return a === b || Math.abs(a - b) <= TOLERANCE;
}

/**
 * Is a value inside `[min, max]`, both bounds included?
 *
 * @param value the computed number
 * @param min the lower bound
 * @param max the upper bound
 */
export function withinRange(value: number, min: number, max: number): boolean {
  return reachesThreshold(value, min) && reachesThreshold(max, value);
}

/**
 * Order of two computed numbers for `sort`, ascending; numbers that differ by a floating point error are a tie, so
 * the next criterion decides.
 *
 * @param a the first number
 * @param b the second number
 * @returns a negative number, zero or a positive number
 */
export function compareNumbers(a: number, b: number): number {
  return sameNumber(a, b) ? 0 : a - b;
}
