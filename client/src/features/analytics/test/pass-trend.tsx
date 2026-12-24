/**
 * @module features/analytics/test/pass-trend
 * @description PRD-56 FR-13: «Динамика» — passages and the share of the passed by the month of
 * start (wireframe approved/analytics-overview.html).
 *
 * The amount stands beside the rate because a rate means nothing without it: 80 % of five and 80 %
 * of four hundred are points of different worth. Where a month has fewer judged passages than the
 * minimum, there is no point at all, and the hint says why.
 *
 * A test that pronounces no verdicts keeps its bars: people do pass it, and when they did is a
 * fact. The line is absent there — a zero would be a failure nobody had.
 */
import { BarLineChart, Card, CardBody, CardHeader, Text } from "@skillum/ui-kit";

import { percent } from "../format";
import { emptySelectionText, type SelectionSize } from "./empty-selection";

/** A month as `GET /api/analytics/tests/:testId` gives it. */
export interface PassTrendPointView {
  /** `YYYY-MM`. */
  key: string;
  /** «сентябрь 2026». */
  label: string;
  /** All selected passages started in the month. */
  attempts: number;
  /** Passages with a verdict. */
  judged: number;
  passed: number;
  /** Share of the passed among the judged; `null` — there were none. */
  passRate: number | null;
}

/** Properties of the card. */
export interface PassTrendProps {
  points: PassTrendPointView[];
  /** Fewer judged passages than this give no share for the month. */
  minObservations: number;
  /** The test judges nobody: bars only. */
  measurement: boolean;
  selection: SelectionSize;
}

const MONTHS = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

/** First letter in upper case: the month heads the hint. */
function capitalised(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The month under the axis; the year is named at the first month and at every January. */
function axisLabel(key: string, first: boolean): string {
  const [year, month] = key.split("-");
  const name = MONTHS[Number(month) - 1];
  return first || month === "01" ? `${name} ${year}` : name;
}

/**
 * «Динамика».
 *
 * @param props months of the selection and the kind of the test
 * @returns the card with the chart, or with the reason why there is none
 */
export function PassTrend({ points, minObservations, measurement, selection }: PassTrendProps) {
  const subtitle = measurement ? "Прохождения по месяцам начала" : "По месяцам начала прохождения";
  const chartPoints = points.map((point, index) => {
    const share = point.judged < minObservations ? null : point.passRate;
    return {
      id: point.key,
      label: capitalised(point.label),
      axisLabel: axisLabel(point.key, index === 0),
      major: index === 0 || point.key.endsWith("-01"),
      bar: point.attempts,
      line: measurement || share === null ? null : Math.round(share),
      details: [
        ["Прохождений", String(point.attempts)] as const,
        ...(measurement ? [] : [
          ["С исходом", String(point.judged)] as const,
          ["Успешных", `${point.passed} · ${share === null ? "мало данных" : percent(share)}`] as const,
        ]),
      ],
    };
  });

  return (
    <Card>
      <CardHeader title="Динамика" subtitle={points.length === 0 ? undefined : subtitle} />
      <CardBody>
        {points.length === 0 ? (
          <Text tone="muted">{emptySelectionText(selection)}</Text>
        ) : (
          <BarLineChart
            title={measurement ? "Прохождения по месяцам" : "Прохождения и доля успешных по месяцам"}
            points={chartPoints}
            barName="прохождений, шкала слева"
            lineName={measurement ? undefined : "доля успешных, шкала справа"}
          />
        )}
      </CardBody>
    </Card>
  );
}
