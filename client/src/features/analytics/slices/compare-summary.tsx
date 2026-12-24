/**
 * @module features/analytics/slices/compare-summary
 * @description PRD-56 FR-07: «Сводные показатели по группам» — mean, median, minimum, maximum and N
 * of every slice, row by row the same as in the plot above.
 *
 * N belongs to the row: a topic may have been delivered not to everyone. The minimum of
 * observations is checked row by row for the same reason.
 */
import { Fragment } from "react";

import { Card, CardBody, CardHeader, SegmentedControl, Stack, Text } from "@skillum/ui-kit";

import { TermHint } from "../test/term-hint";
import {
  comparisonRows, maxPointsOf, number, spreadOf, type ComparisonRow, type ComparisonView, type Unit,
} from "./comparison";
import { RowName, SliceName, type SliceTones } from "./comparison-names";
import { isEnough, medianRange } from "./difference";

/** Columns of one slice. */
const MEASURES = [
  ["mean", "Среднее"], ["median", "Медиана"], ["min", "Мин."], ["max", "Макс."],
] as const;

/** «из 20»; where the passages had different maximums — «из 16–20». */
function maximumText(row: ComparisonRow): string | null {
  const range = maxPointsOf(row);
  if (!range) return null;
  return `из ${range.min === range.max ? number(range.max) : `${number(range.min)}–${number(range.max)}`}`;
}

/** Properties of the card. */
export interface CompareSummaryProps {
  data: ComparisonView;
  tones: SliceTones;
  open: ReadonlySet<string>;
  onToggle: (topicId: string) => void;
  /** Units of this table and of the matrices below. */
  unit: Unit;
  onUnitChange: (unit: Unit) => void;
}

/**
 * «Сводные показатели по группам».
 *
 * @param props the comparison, the colours, the open topics and the units
 * @returns the card with the table; its first column stays in place while the rest scrolls
 */
export function CompareSummary({ data, tones, open, onToggle, unit, onUnitChange }: CompareSummaryProps) {
  return (
    <Card>
      <CardHeader
        title="Сводные показатели по группам"
        subtitle={unit === "points"
          ? "Завершённые прохождения, баллы"
          : "Завершённые прохождения, % от максимального балла"}
        trail={(
          <SegmentedControl
            size="s"
            aria-label="Единицы результата"
            value={unit}
            onChange={value => onUnitChange(value as Unit)}
            items={[{ value: "percent", label: "% от максимального балла" }, { value: "points", label: "Баллы" }]}
          />
        )}
      />
      <CardBody>
        <Stack gap={4}>
          <div className="ou-grid tb-compare tb-compare--summary">
            <div className="ou-grid__scroll">
              <table className="ou-grid__table">
                <thead>
                  <tr>
                    <th rowSpan={2} className="col-stick col-stick--shadow"><div className="ou-grid__th">Показатель</div></th>
                    {data.slices.map(slice => (
                      <th key={slice.id} colSpan={MEASURES.length + 1} className="is-group-start">
                        <div className="ou-grid__th ou-grid__th--center"><SliceName slice={slice} tones={tones} /></div>
                      </th>
                    ))}
                    <th rowSpan={2} className="is-group-start">
                      <div className="ou-grid__th ou-grid__th--center">
                        <TermHint entry={unit === "points" ? "medianRangePoints" : "medianRange"} />
                      </div>
                    </th>
                  </tr>
                  <tr>
                    {data.slices.map(slice => (
                      <Fragment key={slice.id}>
                        {[...MEASURES.map(([, label]) => label), "N"].map((label, index) => (
                          <th key={label} className={index === 0 ? "is-group-start" : undefined}>
                            <div className="ou-grid__th ou-grid__th--center">{label}</div>
                          </th>
                        ))}
                      </Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {comparisonRows(data, open).map(row => {
                    const spreads = row.results.map(result => spreadOf(result, unit));
                    const range = medianRange(spreads, data.minObservations);
                    const maximum = unit === "points" ? maximumText(row) : null;
                    return (
                      <tr key={row.key}>
                        <td className="col-stick col-stick--shadow">
                          <RowName row={row} onToggle={onToggle} />
                          {maximum && (
                            <span className={`ou-grid__cell-sub tb-compare__max${row.kind === "subtopic" ? " tb-compare__max--sub" : ""}`}>
                              {maximum}
                            </span>
                          )}
                        </td>
                        {spreads.map((spread, index) => (
                          <Fragment key={data.slices[index].id}>
                            {isEnough(spread, data.minObservations) ? MEASURES.map(([key], at) => (
                              <td key={key} className={`is-numeric is-align-center${at === 0 ? " is-group-start" : ""}`}>
                                {number(spread[key])}
                              </td>
                            )) : (
                              <td colSpan={MEASURES.length} className="is-align-center is-muted is-group-start">
                                {spread ? "мало данных" : "нет прохождений"}
                              </td>
                            )}
                            <td className="is-numeric is-align-center is-muted">{spread?.n ?? 0}</td>
                          </Fragment>
                        ))}
                        <td className="is-numeric is-align-center is-group-start">{range === null ? "—" : number(range)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <Text variant="body-xs" tone="muted">
            N — число завершённых прохождений с результатом этого показателя
          </Text>
        </Stack>
      </CardBody>
    </Card>
  );
}
