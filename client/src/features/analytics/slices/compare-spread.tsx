/**
 * @module features/analytics/slices/compare-spread
 * @description PRD-56 FR-07: «Распределение результатов» — one line per slice in every row.
 *
 * Passages are counted, not people. The scale is always 0–100 %: rows of different maximums stay
 * comparable, and the switch of units below does not reach here.
 */
import { useState } from "react";
import { ChevronsDownUp, ChevronsUpDown, Info } from "lucide-react";

import {
  BoxPlot, BoxPlotAxis, BoxPlotLegend, Button, Card, CardBody, CardHeader, DataGrid, Stack,
} from "@skillum/ui-kit";

import { HowToReadBoxPlot } from "../test/how-to-read-box-plot";
import { comparisonRows, type ComparisonRow, type ComparisonView } from "./comparison";
import { RowName, type SliceTones } from "./comparison-names";

/** Grid lines of the scale. */
const TICKS = [0, 25, 50, 75, 100];

/** Properties of the card. */
export interface CompareSpreadProps {
  data: ComparisonView;
  tones: SliceTones;
  /** Topics whose subtopics are shown — the same here and in the summary. */
  open: ReadonlySet<string>;
  onToggle: (topicId: string) => void;
  onOpenChange: (open: ReadonlySet<string>) => void;
}

/**
 * «Распределение результатов».
 *
 * @param props the comparison, the colours and the open topics
 * @returns the card with a box plot in every row
 */
export function CompareSpread({ data, tones, open, onToggle, onOpenChange }: CompareSpreadProps) {
  const [helpOpen, setHelpOpen] = useState(false);
  const nested = data.rows.filter(topic => topic.subtopics.length > 0).map(topic => topic.topicId);
  const anyOpen = nested.some(id => open.has(id));
  const hasThreshold = data.threshold !== null || data.rows.some(topic => topic.threshold !== null);

  return (
    <Card>
      <CardHeader title="Распределение результатов" subtitle="Завершённые прохождения, % от максимального балла" />
      <CardBody>
        <Stack gap={4}>
          <Stack direction="row" justify="between" align="center" gap={2} wrap>
            <BoxPlotLegend
              className="tb-compare-legend"
              groups={data.slices.map(slice => ({ id: slice.id, label: slice.name, tone: tones.get(slice.id) }))}
              thresholdLabel={hasThreshold ? "порог" : null}
            />
            <Stack direction="row" align="center" gap={1}>
              {nested.length > 0 && (
                <Button
                  variant="ghost"
                  size="s"
                  leadingIcon={anyOpen
                    ? <ChevronsDownUp size={14} aria-hidden="true" />
                    : <ChevronsUpDown size={14} aria-hidden="true" />}
                  onClick={() => onOpenChange(new Set(anyOpen ? [] : nested))}
                >
                  {anyOpen ? "Свернуть темы" : "Развернуть темы"}
                </Button>
              )}
              <Button
                variant="ghost"
                size="s"
                leadingIcon={<Info size={14} aria-hidden="true" />}
                onClick={() => setHelpOpen(true)}
              >
                Как читать график?
              </Button>
            </Stack>
          </Stack>
          <DataGrid
            className="tb-compare tb-compare--spread"
            columns={[
              {
                key: "name",
                header: "Показатель",
                width: "24%",
                render: (row: ComparisonRow) => <RowName row={row} onToggle={onToggle} />,
              },
              {
                key: "plot",
                header: <BoxPlotAxis ticks={TICKS} />,
                width: "76%",
                render: (row: ComparisonRow) => (
                  <BoxPlot
                    title={row.name}
                    series={data.slices.map((slice, index) => ({
                      id: slice.id,
                      label: slice.name,
                      tone: tones.get(slice.id),
                      spread: row.results[index]?.percents ?? null,
                    }))}
                    ticks={TICKS}
                    threshold={row.threshold}
                    minObservations={data.minObservations}
                  />
                ),
              },
            ]}
            rows={comparisonRows(data, open)}
            rowKey={row => row.key}
          />
        </Stack>
      </CardBody>
      <HowToReadBoxPlot open={helpOpen} onClose={() => setHelpOpen(false)} />
    </Card>
  );
}
