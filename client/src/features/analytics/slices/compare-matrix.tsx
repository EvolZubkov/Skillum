/**
 * @module features/analytics/slices/compare-matrix
 * @description PRD-56 FR-07: «Матрицы различий» — the slice of the column minus the slice of the row.
 *
 * The colours are neutral and say how large a difference is: a group that scored lower is not a
 * failure by itself, and nothing here is tested for statistical significance.
 */
import { useState, type CSSProperties } from "react";
import { Info } from "lucide-react";

import {
  Accordion, AccordionItem, Card, CardBody, CardHeader, Grid, SegmentedControl, Stack, Text,
} from "@skillum/ui-kit";

import { NBSP } from "../format";
import {
  maxPointsOf, number, spreadOf, topicRows, totalRow, type ComparisonRow, type ComparisonView, type Unit,
} from "./comparison";
import { SliceName, type SliceTones } from "./comparison-names";
import { differenceLevel, differenceOf, roundedDifference, type Measure } from "./difference";

/** Steps of the legend from the lowest column to the highest one. */
const RAMP = ["lower-3", "lower-2", "lower-1", "0", "higher-1", "higher-2", "higher-3"];

/** «+8 п. п.», «−0,5»; zero has no sign. */
function differenceText(difference: number, unit: Unit): string {
  const sign = difference > 0 ? "+" : difference < 0 ? "−" : "";
  return `${sign}${number(Math.abs(difference))}${unit === "percent" ? `${NBSP}п.${NBSP}п.` : ""}`;
}

/** Properties shared by the card and its matrices. */
interface MatrixContext {
  data: ComparisonView;
  tones: SliceTones;
  unit: Unit;
}

/** The matrix of one row of the comparison. */
function Matrix({ data, tones, unit, row, measure, title = row.name }: MatrixContext & {
  row: ComparisonRow; measure: Measure; title?: string;
}) {
  const spreads = row.results.map(result => spreadOf(result, unit));
  const scale = unit === "percent" ? 100 : maxPointsOf(row)?.max ?? 0;

  return (
    <Stack gap={2}>
      <Text variant="body-s" weight="medium">{title}</Text>
      <div className="ou-grid tb-compare tb-compare--matrix">
        <div className="ou-grid__scroll">
          <table className="ou-grid__table" aria-label={`${title}: различия срезов`}>
            <thead>
              <tr>
                <th><div className="ou-grid__th">Срез</div></th>
                {data.slices.map(slice => (
                  <th key={slice.id}>
                    <div className="ou-grid__th ou-grid__th--center"><SliceName slice={slice} tones={tones} /></div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.slices.map((slice, rowIndex) => (
                <tr key={slice.id}>
                  <td><SliceName slice={slice} tones={tones} /></td>
                  {data.slices.map((column, index) => {
                    if (index === rowIndex) return <td key={column.id} className="is-align-center">—</td>;
                    const exact = differenceOf(spreads[index], spreads[rowIndex], measure, data.minObservations);
                    if (exact === null) {
                      return <td key={column.id} className="is-align-center is-muted">мало данных</td>;
                    }
                    const difference = roundedDifference(exact);
                    const level = differenceLevel(difference, scale);
                    return (
                      <td
                        key={column.id}
                        className={`is-numeric is-align-center${level > 0
                          ? ` tb-diff tb-diff--${difference > 0 ? "higher" : "lower"}-${level}`
                          : ""}`}
                      >
                        {differenceText(difference, unit)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Stack>
  );
}

/** What a cell and its colour mean. */
function HowToRead({ unit }: { unit: Unit }) {
  return (
    <Stack gap={3}>
      <Text variant="body-s" weight="medium">Как читать</Text>
      <Text variant="body-s" tone="muted">
        В ячейке — результат среза в столбце минус результат среза в строке. Плюс означает, что у столбца выше.
      </Text>
      <Stack gap={1}>
        <div className="tb-diff-ramp" aria-hidden="true">
          {RAMP.map(step => <span key={step} className={`tb-diff tb-diff--${step}`} />)}
        </div>
        <Stack direction="row" justify="between">
          <Text variant="body-xs" tone="muted">у столбца ниже</Text>
          <Text variant="body-xs" tone="muted">
            {unit === "percent" ? `до 5${NBSP}п.${NBSP}п.` : `до 5${NBSP}% шкалы`}
          </Text>
          <Text variant="body-xs" tone="muted">у столбца выше</Text>
        </Stack>
      </Stack>
      <Text variant="body-xs" tone="muted">
        {`Насыщеннее цвет — больше разница: от 5, от 10 и от 20${NBSP}% шкалы. Цвет не означает «хорошо» или «плохо».`}
      </Text>
    </Stack>
  );
}

/**
 * «Матрицы различий».
 *
 * @param props the comparison, the colours of the slices and the units chosen in the summary
 * @returns the card: the matrix of the test, and a folded one of every topic with its subtopics
 */
export function CompareMatrix({ data, tones, unit }: MatrixContext) {
  const [measure, setMeasure] = useState<Measure>("mean");
  const [open, setOpen] = useState<string[]>([]);
  const shared = { data, tones, unit, measure };
  // The two colours are a setting of the installation; the steps are mixed from them in the styles.
  const colors = {
    "--tb-diff-higher": data.differenceColors.higher,
    "--tb-diff-lower": data.differenceColors.lower,
  } as CSSProperties;

  return (
    <Card>
      <CardHeader
        title="Матрицы различий"
        subtitle={`${measure === "median" ? "Разница медиан" : "Разница средних"}, ${unit === "points" ? "баллы" : "процентные пункты"}`}
        trail={(
          <SegmentedControl
            size="s"
            aria-label="Что вычитать"
            value={measure}
            onChange={value => setMeasure(value as Measure)}
            items={[{ value: "mean", label: "Разница средних" }, { value: "median", label: "Разница медиан" }]}
          />
        )}
      />
      <CardBody>
        <div className="tb-diff-scope" style={colors}>
          <Stack gap={4}>
            <Grid minItem="xl" gap={6} className="tb-diff-grid">
              <Matrix {...shared} row={totalRow(data)} />
              <HowToRead unit={unit} />
            </Grid>
            {data.rows.length > 0 && (
              <Accordion type="multiple" value={open} onChange={value => setOpen([value].flat())}>
                {data.rows.map(topic => (
                  <AccordionItem key={topic.topicId} value={topic.topicId} title={topic.topicName}>
                    {open.includes(topic.topicId) && (
                      <Grid minItem="xl" gap={6} className="tb-diff-grid">
                        {topicRows(data, topic).map(row => (
                          <Matrix
                            key={row.key}
                            {...shared}
                            row={row}
                            title={row.kind === "topic" ? "Тема целиком" : row.name}
                          />
                        ))}
                      </Grid>
                    )}
                  </AccordionItem>
                ))}
              </Accordion>
            )}
            <Stack direction="row" gap={2} align="center">
              <Info size={16} aria-hidden="true" className="tb-diff-note" />
              <Text variant="body-s" tone="muted">
                Различия носят описательный характер и не проверялись на статистическую значимость
              </Text>
            </Stack>
          </Stack>
        </div>
      </CardBody>
    </Card>
  );
}
