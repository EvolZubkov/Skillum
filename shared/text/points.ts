/**
 * @module shared/text/points
 *
 * How a number of POINTS is written for a reader: rounded to one decimal, as the results
 * screen rounds it (`round1` of {@link module:shared/template/result-context}), with a decimal
 * comma, and followed by the word «балл» in the form that agrees with the number.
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
 * A number of points without the word: «3», «2,5».
 *
 * @param n points
 * @returns the value with at most one decimal and a decimal comma
 */
export function formatPointsValue(n: number): string {
  return String(round1(n)).replace(".", ",");
}

/**
 * «балл» / «балла» / «баллов» agreeing with a number of points. A fraction always takes
 * «балла» («2,5 балла»); the number is rounded first, so `2.04` agrees as «2».
 *
 * @param n points
 * @returns the word form
 */
export function pointsWord(n: number): string {
  const r = round1(n);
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
  return `${formatPointsValue(earned)} / ${formatPointsValue(possible)} ${pointsWord(possible)}`;
}

/**
 * A percent the way the results screen prints it: one decimal at most, a decimal comma, the sign
 * glued to the number, no «,0» on a whole value — «84%», «83,7%».
 *
 * @param n percent, 0-100
 * @returns the formatted percent
 */
export function formatPercent(n: number): string {
  return `${formatPointsValue(n)}%`;
}

/**
 * A change in percent with an explicit sign: «+22,5%», «-3%», «0%» for no change.
 *
 * @param n change, percent points
 * @returns the formatted change
 */
export function formatPercentDelta(n: number): string {
  const text = formatPercent(n);
  return n > 0 && !text.startsWith("-") && text !== "0%" ? `+${text}` : text;
}
