/**
 * @module shared/template/display-number
 *
 * What a number of the render context is measured against. A layout binds a bare path
 * (`data-path="result.earnedPoints"`), so the engine itself has to know the WHOLE behind it to
 * keep 0.95 of 1 from being printed as «1» (see {@link module:shared/text/points}).
 *
 * The package renders content pages with its own copies of this list — `templateCore.js` and
 * `renderers.js`; `tests/display-number-parity.test.ts` keeps the three in step.
 *
 * Pure — no DOM, no Node; safe for the `TBTemplate` runtime bundle.
 */
import { formatPercentValue, formatPointsValue } from "../text/points";

/** Context paths of an attempt's percents. */
export const PERCENT_PATHS: readonly string[] = [
  "result.scorePercent",
  "sectionResult.scorePercent",
  "state.priorResult.percent",
];

/**
 * A context number as the reader sees it.
 *
 * @param value the number at `path`
 * @param path dot-notation path bound by a layout
 * @param resolve reads another path of the same context
 * @returns the text
 */
export function displayNumber(value: number, path: string, resolve: (path: string) => unknown): string {
  if (PERCENT_PATHS.includes(path)) return formatPercentValue(value);
  const possible = path === "result.earnedPoints" ? resolve("result.possiblePoints") : undefined;
  return formatPointsValue(value, typeof possible === "number" ? possible : undefined);
}
