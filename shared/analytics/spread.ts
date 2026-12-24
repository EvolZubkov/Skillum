/**
 * @module shared/analytics/spread
 * @description Summary of a distribution: what a box plot draws and its hint names.
 *
 * Quartiles are taken by linear interpolation at the position `(n - 1) * p` — the way Excel
 * counts `QUARTILE.INC` («КВАРТИЛЬ.ВКЛ»). The customer checks the screen against the exported
 * book, and another of the dozen accepted methods would give another number on a small selection.
 *
 * Nothing is rounded here: rounding belongs to the place that prints the number.
 */

/** Summary of a distribution. */
export interface Spread {
  /** Number of values. */
  n: number;
  min: number;
  /** First quartile — the left edge of the box. */
  q1: number;
  median: number;
  /** Mean of ALL the values, outliers included. */
  mean: number;
  /** Third quartile — the right edge of the box. */
  q3: number;
  max: number;
  /** The lowest OBSERVED value not below `q1 - 1.5 * IQR`. */
  whiskerLow: number;
  /** The highest OBSERVED value not above `q3 + 1.5 * IQR`. */
  whiskerHigh: number;
  /** Values beyond the whiskers, ascending; equal ones are one record with the count. */
  outliers: Array<{ value: number; count: number }>;
}

/** How many interquartile ranges a whisker may reach. */
const WHISKER_IQR = 1.5;

/** Quantile of sorted values by linear interpolation (`QUARTILE.INC`). */
function quantile(sorted: readonly number[], p: number): number {
  const position = (sorted.length - 1) * p;
  const below = Math.floor(position);
  const above = Math.ceil(position);
  return sorted[below] + (sorted[above] - sorted[below]) * (position - below);
}

/**
 * Summarise values into what the box plot shows.
 *
 * @param values values in any order; the array is not changed
 * @returns the summary, or `null` when there is nothing to summarise
 */
export function summariseSpread(values: readonly number[]): Spread | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const reach = (q3 - q1) * WHISKER_IQR;
  const inside = sorted.filter(value => value >= q1 - reach && value <= q3 + reach);

  const outliers = new Map<number, number>();
  for (const value of sorted) {
    if (value < q1 - reach || value > q3 + reach) outliers.set(value, (outliers.get(value) ?? 0) + 1);
  }

  return {
    n: sorted.length,
    min: sorted[0],
    q1,
    median: quantile(sorted, 0.5),
    mean: sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
    q3,
    max: sorted[sorted.length - 1],
    // At least one observation always lies between the fences: the quartiles themselves are
    // interpolated between observed values.
    whiskerLow: inside[0],
    whiskerHigh: inside[inside.length - 1],
    outliers: [...outliers.entries()].map(([value, count]) => ({ value, count })),
  };
}
