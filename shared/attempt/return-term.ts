/**
 * @module shared/attempt/return-term
 *
 * PRD-74 «Срок возврата к начатой попытке»: the pure arithmetic of the term an unfinished
 * attempt waits for its learner.
 *
 * The term is a test setting (`tests.attempt_return_term_hours`); absence means «no term of
 * its own» — the attempt lives as long as the LMS assignment (or the web attempt) does. When a
 * term is set, it is counted from the LAST ACTIVITY on the attempt (the last saved answer or
 * leave), not from its start, so a learner who answered yesterday does not lose an attempt
 * begun a week ago.
 *
 * The server and the web client import this module. The SCORM runtime is ES5 without imports
 * and repeats the comparison in `sessionRecovery.js`; the boundary values in
 * `tests/return-term.test.ts` are the parity contract between the two copies.
 */

/** Smallest term the author can set, in hours. */
export const RETURN_TERM_MIN_HOURS = 1;

/** Largest term the author can set, in hours (one year). */
export const RETURN_TERM_MAX_HOURS = 8760;

const HOUR_MS = 60 * 60 * 1000;

/**
 * Whether a value is a legal term: a whole number of hours inside the allowed range.
 *
 * @param value - candidate term as received from a form, a request body or a workbook
 * @returns `true` for an integer from {@link RETURN_TERM_MIN_HOURS} to {@link RETURN_TERM_MAX_HOURS}
 */
export function isReturnTermValid(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= RETURN_TERM_MIN_HOURS &&
    value <= RETURN_TERM_MAX_HOURS
  );
}

/**
 * Whether the return term has run out for an attempt.
 *
 * Fails open on every unknown: no term, no (or unreadable) last-activity instant, or an
 * activity instant in the future all read as «not expired», so a missing fact never closes an
 * attempt on its own.
 *
 * @param lastActivity - last activity instant: ISO string, `Date` or epoch milliseconds
 * @param nowMs - current instant in epoch milliseconds (the caller picks the clock)
 * @param termHours - the test's term in hours, `null`/`undefined` when the test has none
 * @returns `true` only when strictly more than `termHours` hours passed since `lastActivity`
 */
export function isReturnTermExpired(
  lastActivity: string | number | Date | null | undefined,
  nowMs: number,
  termHours: number | null | undefined,
): boolean {
  if (termHours == null) return false;
  if (lastActivity == null) return false;
  const at = lastActivity instanceof Date ? lastActivity.getTime() : new Date(lastActivity).getTime();
  if (Number.isNaN(at)) return false;
  return nowMs - at > termHours * HOUR_MS;
}
