/**
 * @module features/analytics/slices/difference
 * @description PRD-56 FR-07: the arithmetic of the comparison of slices.
 *
 * Differences are taken from the unrounded summaries, so they may be 0.1 away from the difference
 * of the printed numbers. A colour says how large a difference is, not whether it is good.
 */
import type { BoxPlotSpread, BoxPlotTone } from "@skillum/ui-kit";

/** What the matrices subtract. */
export type Measure = "mean" | "median";

/** Step of the colour: 0 — none. */
export type DifferenceLevel = 0 | 1 | 2 | 3;

/** Steps of the colour, in percent of the scale. */
const STEPS = [5, 10, 20] as const;

const TONES: readonly BoxPlotTone[] = [1, 2, 3, 4];

/** Whether the numbers of a summary are worth printing. */
export function isEnough(spread: BoxPlotSpread | null | undefined, minObservations: number): spread is BoxPlotSpread {
  return !!spread && spread.n >= minObservations;
}

/**
 * The slice of the column minus the slice of the row.
 *
 * @returns `null` while either of them has too few passages
 */
export function differenceOf(
  column: BoxPlotSpread | null,
  row: BoxPlotSpread | null,
  measure: Measure,
  minObservations: number,
): number | null {
  if (!isEnough(column, minObservations) || !isEnough(row, minObservations)) return null;
  return column[measure] - row[measure];
}

/** A difference as it is printed: to one decimal. */
export function roundedDifference(difference: number): number {
  return Math.round(difference * 10) / 10;
}

/**
 * Step of the colour of a difference.
 *
 * The printed number decides: a cell that reads «5» must not stay without the colour the legend
 * promises from five.
 *
 * @param difference difference in the units of the scale
 * @param scale upper end of the scale: 100 for percents, the maximum of the row for points
 */
export function differenceLevel(difference: number, scale: number): DifferenceLevel {
  if (scale <= 0) return 0;
  // Without the rounding 0.3 of 6 is 4.999… per cent.
  const share = Number(((Math.abs(roundedDifference(difference)) / scale) * 100).toFixed(6));
  return STEPS.filter(step => share >= step).length as DifferenceLevel;
}

/**
 * «Размах медиан»: the largest median minus the smallest.
 *
 * @returns `null` while fewer than two slices have enough passages
 */
export function medianRange(
  spreads: ReadonlyArray<BoxPlotSpread | null>,
  minObservations: number,
): number | null {
  const medians = spreads
    .filter((spread): spread is BoxPlotSpread => isEnough(spread, minObservations))
    .map(spread => spread.median);
  return medians.length < 2 ? null : Math.max(...medians) - Math.min(...medians);
}

/**
 * Colours of the selected slices.
 *
 * A colour belongs to the slice, not to its place: when a neighbour is removed, the rest keep
 * theirs, and the next slice takes the first free one.
 *
 * @param previous colours before the change of the selection
 * @param ids selected slices in their order
 */
export function assignTones(
  previous: ReadonlyMap<string, BoxPlotTone>,
  ids: readonly string[],
): Map<string, BoxPlotTone> {
  const taken = new Set(ids.map(id => previous.get(id)));
  const free = TONES.filter(tone => !taken.has(tone));
  return new Map(ids.map(id => [id, previous.get(id) ?? free.shift() ?? TONES[0]]));
}
