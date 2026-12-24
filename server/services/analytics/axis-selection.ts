/**
 * @module server/services/analytics/axis-selection
 * @description PRD-56 FR-06a, PRD-66 FR-51e: a breakdown by an axis together with the attempt rule.
 *
 * A row of the breakdown is a condition of its own: it is applied BEFORE the attempt is chosen,
 * like every condition that names which passages are looked at. Then the number in the row equals
 * the number of registry rows behind it: the registry opened from «Сентябрь» with «Только
 * последняя» takes the last attempt of September, not the passages of those whose very last
 * attempt fell on September.
 *
 * The attempt NUMBER is counted over all the passages of the page before the choice and before the
 * conditions on the result: a second attempt stays the second even when only failed ones are shown.
 */
import { pickedIdsOf, poolFilterOf } from "./attempt-selection";
import { loadObservations, type ObservationFilter, type ObservationScope } from "./observations";
import { splitByAxis, type AxisBucket, type AxisContext, type SliceAxis } from "./slice-axis";

/**
 * Split the selection of the page by an axis.
 *
 * @param filter conditions of the page, the attempt rule included
 * @param scope tests the reader may see
 * @param axis the axis
 * @param context dictionaries of the axis
 * @returns the rows that still hold a passage after every condition
 */
export async function loadAxisBuckets(
  filter: ObservationFilter,
  scope: ObservationScope,
  axis: SliceAxis,
  context: AxisContext,
): Promise<AxisBucket[]> {
  const attempts = filter.attempts ?? "all";
  const { rows: pool } = await loadObservations(poolFilterOf(filter), scope);
  const onResult = !!(filter.outcomes?.length || filter.wrongQuestionIds?.length);
  const matching = onResult
    ? new Set((await loadObservations({ ...filter, attempts: undefined }, scope)).rows.map(row => row.id))
    : null;

  return splitByAxis(pool, axis, context)
    .map(bucket => {
      const picked = pickedIdsOf(bucket.observations, attempts);
      return {
        ...bucket,
        observations: bucket.observations.filter(o =>
          (picked === null || picked.has(o.id)) && (matching === null || matching.has(o.id))),
      };
    })
    .filter(bucket => bucket.observations.length > 0);
}
