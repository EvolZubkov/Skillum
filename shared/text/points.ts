/**
 * @module shared/text/points
 *
 * How a number of POINTS is written for a reader: rounded to one decimal, as the results
 * screen rounds it (`round1` of {@link module:shared/template/result-context}), with a decimal
 * comma, and followed by the word «балл» in the form that agrees with the number.
 *
 * One decimal alone lied in three places: 0.95 of 1 read «1 / 1» beside the «Частично» mark, 0.04
 * read «0», and 69.96 % read «70%» beside a missed threshold of 70. So a number is never rounded UP
 * to a whole one, nor up to its maximum, nor down to zero: points keep hundredths in these cases
 * ({@link roundPoints}), a percent is rounded down to a tenth ({@link roundPercent}). A threshold is
 * authored as a whole number, so the rule does not need to know it.
 *
 * Percent has its own formatter here ({@link formatPercent}) for the same reason.
 *
 * Points are fractional more often than not: graded scoring, scenario axes and partial credit
 * give values like `2.50971`. Screens that printed the raw value showed «2.50971 / 3 балл» —
 * four decimals, a decimal point and a word that agreed with nothing. One formatter, shared by
 * the pass-condition wording of both hosts, the learner history and the analytics attempt
 * window, keeps them in step.
 *
 * Pure — no DOM, no Node; safe for the `TBTemplate` runtime bundle.
 */

/** A difference below this is a floating point error, not a missing part of the score. */
const EPSILON = 1e-9;

/** Did rounding lift the number to a whole one it has not reached? */
function liftedToInteger(short: number, value: number): boolean {
  return Number.isInteger(short) && value < short - EPSILON;
}

/**
 * Round to one decimal, the precision every learner-facing score uses.
 *
 * @param n points; a non-number reads as zero
 * @returns the rounded value
 */
function round1(n: number): number {
  return Math.round((Number(n) || 0) * 10) / 10;
}

/**
 * Round points for reading: one decimal, unless it would turn a partial score into the full one or
 * into the next whole number, or a non-zero score into zero. Then hundredths are kept: rounded DOWN
 * in the first two cases, not less than 0.01 in the last. Rounding the result again gives the same
 * number.
 *
 * @param n points; a non-number reads as zero
 * @param whole the maximum the points are out of; without it the number is a price or a threshold,
 *   not a score, and takes plain tenths
 * @returns the number to show
 */
export function roundPoints(n: number, whole?: number | null): number {
  const value = Number(n) || 0;
  const short = round1(value);
  if (typeof whole !== "number" || !Number.isFinite(whole) || value <= EPSILON) return short;
  if (short === 0) return Math.max(Math.round(value * 100) / 100, 0.01);
  const lookedFull = value < whole - EPSILON && short >= round1(whole);
  return lookedFull || liftedToInteger(short, value) ? Math.floor(value * 100 + EPSILON) / 100 : short;
}

/**
 * Round a percent for reading: one decimal, never lifted to a whole number it has not reached —
 * 69.96 is 69.9, not the threshold of 70, and 99.96 is 99.9, not 100. A tenth rather than
 * hundredths, so that the number fits the ring of a report. A non-zero percent is not zero.
 *
 * @param n percent, 0-100; a non-number reads as zero
 * @returns the number to show
 */
export function roundPercent(n: number): number {
  const value = Number(n) || 0;
  const short = round1(value);
  if (value <= EPSILON) return short;
  if (short === 0) return Math.max(Math.round(value * 100) / 100, 0.01);
  return liftedToInteger(short, value) ? Math.floor(value * 10 + EPSILON) / 10 : short;
}

/** A number the Russian way: a decimal comma. */
function withComma(n: number): string {
  return String(n).replace(".", ",");
}

/**
 * A number of points without the word: «3», «2,5»; with its whole given — «0,95» of 1.
 *
 * @param n points
 * @param whole the maximum the points are out of, see {@link roundPoints}
 * @returns the value with a decimal comma
 */
export function formatPointsValue(n: number, whole?: number | null): string {
  return withComma(roundPoints(n, whole));
}

/**
 * Both numbers of a pair to read together. When the earned part needed hundredths, the whole shows
 * its own too: «2,51» of «2,54», not of «2,5».
 *
 * @param earned points earned
 * @param possible points possible
 * @returns the two numbers to show
 */
export function roundPointsPair(earned: number, possible: number): [number, number] {
  const left = roundPoints(earned, possible);
  const whole = Number(possible) || 0;
  return [left, left === round1(left) ? round1(whole) : Math.round(whole * 100) / 100];
}

/**
 * Earned and possible points as texts, for a caller with its own separator: `["0,95", "1"]`.
 *
 * @param earned points earned
 * @param possible points possible
 * @returns the two texts
 */
export function formatPointsPair(earned: number, possible: number): [string, string] {
  const [left, right] = roundPointsPair(earned, possible);
  return [withComma(left), withComma(right)];
}

/**
 * «балл» / «балла» / «баллов» agreeing with a number of points. A fraction always takes
 * «балла» («2,5 балла»); the number is rounded first, so `2.04` agrees as «2».
 *
 * @param n points
 * @param whole the maximum the points are out of, see {@link roundPoints}
 * @returns the word form
 */
export function pointsWord(n: number, whole?: number | null): string {
  return wordOf(roundPoints(n, whole));
}

/** The word form after a number already rounded for showing. */
function wordOf(r: number): string {
  if (!Number.isInteger(r)) return "балла";
  const abs = Math.abs(r) % 100;
  const d = abs % 10;
  if (abs > 10 && abs < 20) return "баллов";
  if (d === 1) return "балл";
  if (d > 1 && d < 5) return "балла";
  return "баллов";
}

/**
 * A number of points with its word: «1 балл», «2,5 балла», «7 баллов».
 *
 * @param n points
 * @returns the formatted value and word
 */
export function formatPoints(n: number): string {
  return `${formatPointsValue(n)} ${pointsWord(n)}`;
}

/**
 * Earned out of possible: «2,5 / 3 балла». The word agrees with the MAXIMUM, because the pair
 * reads «два с половиной из трёх баллов».
 *
 * @param earned points earned
 * @param possible points possible
 * @returns the pair with a single word
 */
export function formatPointsOf(earned: number, possible: number): string {
  const [left, right] = roundPointsPair(earned, possible);
  return `${withComma(left)} / ${withComma(right)} ${wordOf(right)}`;
}

/**
 * A percent without the sign, for a layout that prints the sign itself: «84», «69,9».
 *
 * @param n percent, 0-100
 * @returns the value with a decimal comma, see {@link roundPercent}
 */
export function formatPercentValue(n: number): string {
  return withComma(roundPercent(n));
}

/**
 * A percent the way the results screen prints it: one decimal at most, a decimal comma, the sign
 * glued to the number, no «,0» on a whole value — «84%», «83,7%». 69.96 reads «69,9%», not «70%».
 *
 * @param n percent, 0-100
 * @returns the formatted percent
 */
export function formatPercent(n: number): string {
  return `${formatPercentValue(n)}%`;
}

/**
 * A change in percent with an explicit sign: «+22,5%», «-3%», «0%» for no change.
 *
 * @param n change, percent points
 * @returns the formatted change
 */
export function formatPercentDelta(n: number): string {
  // A change has no full value to be confused with, so it keeps plain tenths.
  const text = `${formatPointsValue(n)}%`;
  return n > 0 && !text.startsWith("-") && text !== "0%" ? `+${text}` : text;
}
