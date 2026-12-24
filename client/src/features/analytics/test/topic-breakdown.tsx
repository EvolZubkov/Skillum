/**
 * @module features/analytics/test/topic-breakdown
 * @description PRD-56 FR-14, FR-14a: topics and subtopics of the test (wireframe
 * approved/analytics-overview.html).
 *
 * A row is counted over the completed passages that have a result of the topic, and the column
 * «Прохождений» says how many there were: the mean, the share and the plot beside it describe
 * exactly these passages. Below the minimum of observations they give way to «мало данных».
 *
 * There is no verdict column: the threshold judges ONE passage, the mean has no outcome. There is
 * no share of correct answers either (owner's decision 2026-12-11): its unit is an answer, not a
 * passage, and beside the result of the topic two percents read as one number counted twice. The
 * difficulty of separate questions is on the «Вопросы» tab.
 *
 * Percents share one scale, its labels stand in the header of the column. In points every row has
 * a scale of its own — topics cost differently, — so the ends are printed beside the plot.
 */
import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Info } from "lucide-react";

import {
  BoxPlot,
  BoxPlotAxis,
  BoxPlotLegend,
  Button,
  Card,
  CardBody,
  CardHeader,
  DataGrid,
  IconButton,
  SegmentedControl,
  Stack,
  Text,
  type BoxPlotSpread,
} from "@skillum/ui-kit";

import { percent, NBSP } from "../format";
import { emptySelectionText, type SelectionSize } from "./empty-selection";
import { HowToReadBoxPlot } from "./how-to-read-box-plot";
import { TermHint } from "./term-hint";

/** A value that may differ between passages: equal ends mean it does not. */
export interface ValueRangeView {
  min: number;
  max: number;
}

/** Result of a topic or a subtopic over the selected passages. */
export interface TopicSliceView {
  /** Share of the passages that reached the threshold; `null` — none was judged. */
  passedShare: number | null;
  /** Distribution of the results in percent; `null` — no passage has a result. */
  percents: BoxPlotSpread | null;
  /** The same results in points. */
  points: BoxPlotSpread | null;
  /** Possible points of the topic. */
  maxPoints: ValueRangeView | null;
  /** Threshold in percent; `null` — there is none. */
  threshold: ValueRangeView | null;
  /** Threshold in points. */
  thresholdPoints: ValueRangeView | null;
  /** Passages with a result of the topic. */
  inSample: number;
}

/** A topic with its subtopics. */
export interface TopicView extends TopicSliceView {
  topicId: string;
  topicName: string;
  subtopics: Array<TopicSliceView & { name: string }>;
}

/** Properties of the card. */
export interface TopicBreakdownProps {
  topics: TopicView[];
  /** Fewer passages than this get «мало данных» instead of the mean, the share and the plot. */
  minObservations: number;
  /** An adaptive test has no result of a topic: the topic ends with the level reached. */
  adaptive: boolean;
  /** Completed passages of the selection; none — the card says why it is empty. */
  completed: number;
  selection: SelectionSize;
  /** Open the «Выдача» tab, where the levels of an adaptive test are. */
  onOpenDelivery: () => void;
}

/** Units of the results. */
type Unit = "percent" | "points";

/** A row of the table: a topic or a subtopic under it. */
interface Row extends TopicSliceView {
  key: string;
  name: string;
  /** Set on a topic that has subtopics: whether they are hidden. */
  collapsed?: boolean;
  topicId: string;
  isSubtopic: boolean;
}

const NUMBER = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

/** Topics as a flat list: subtopics go right under their topic unless it is collapsed. */
function rowsOf(topics: TopicView[], collapsed: ReadonlySet<string>): Row[] {
  return topics.flatMap(topic => {
    const hidden = collapsed.has(topic.topicId);
    const head: Row = {
      ...topic,
      key: topic.topicId,
      name: topic.topicName,
      isSubtopic: false,
      collapsed: topic.subtopics.length > 0 ? hidden : undefined,
    };
    return hidden ? [head] : [head, ...topic.subtopics.map(subtopic => ({
      ...subtopic,
      key: `${topic.topicId}:${subtopic.name}`,
      topicId: topic.topicId,
      isSubtopic: true,
    }))];
  });
}

/** One number, or the ends of the range when the passages differ. */
function rangeText(range: ValueRangeView | null, unit: Unit): string {
  if (!range) return "—";
  const low = NUMBER.format(range.min);
  const high = NUMBER.format(range.max);
  const value = low === high ? low : `${low}–${high}`;
  return unit === "percent" ? `${value}${NBSP}%` : value;
}

/** Mean result of a row in the chosen units. */
function MeanResult({ row, unit }: { row: Row; unit: Unit }) {
  if (unit === "percent") return <>{percent(row.percents?.mean)}</>;
  if (!row.points || !row.maxPoints) return <>—</>;
  const mean = NUMBER.format(row.points.mean);
  const { min, max } = row.maxPoints;
  if (min === max) return <>{`${mean} из ${NUMBER.format(max)}`}</>;
  return (
    <>
      {mean}
      <span className="ou-grid__cell-sub">{`максимум ${rangeText(row.maxPoints, unit)}`}</span>
    </>
  );
}

/**
 * «Темы и подтемы».
 *
 * @param props topics in the order of the test's sections and the kind of the test
 * @returns the card with the table, or with the reason why there is none
 */
export function TopicBreakdown({
  topics, minObservations, adaptive, completed, selection, onOpenDelivery,
}: TopicBreakdownProps) {
  const [unit, setUnit] = useState<Unit>("percent");
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [helpOpen, setHelpOpen] = useState(false);

  if (completed === 0 || adaptive) {
    return (
      <Card>
        <CardHeader title="Темы и подтемы" />
        <CardBody>
          {completed === 0 ? (
            <Text tone="muted">{emptySelectionText(selection)}</Text>
          ) : (
            <Stack direction="row" justify="between" align="center" gap={4} wrap>
              <Text tone="muted">
                Результат темы в адаптивном тесте — достигнутый уровень. Уровни по темам — на вкладке «Выдача».
              </Text>
              <Button variant="ghost" size="s" onClick={onOpenDelivery}>Открыть «Выдачу»</Button>
            </Stack>
          )}
        </CardBody>
      </Card>
    );
  }

  const nested = topics.filter(topic => topic.subtopics.length > 0).map(topic => topic.topicId);
  const allCollapsed = nested.every(id => collapsed.has(id));
  const toggle = (topicId: string) => setCollapsed(previous => {
    const next = new Set(previous);
    if (!next.delete(topicId)) next.add(topicId);
    return next;
  });

  /** A number of a row, or the words in its place when the passages are too few for it. */
  const measured = (row: Row, value: ReactNode) => {
    if (row.inSample === 0) return "—";
    return row.inSample < minObservations ? <Text variant="body-s" tone="muted">мало данных</Text> : value;
  };

  const columns = [
    {
      key: "name",
      header: "Тема · подтема",
      frozen: true,
      width: "24%",
      render: (row: Row) => (row.isSubtopic ? (
        <span className="tb-topics__subtopic">{row.name}</span>
      ) : (
        <span className="tb-topics__topic ou-grid__cell-strong">
          {row.collapsed === undefined ? <span className="tb-topics__pad" /> : (
            <IconButton
              size="s"
              variant="ghost"
              aria-label={`${row.collapsed ? "Развернуть" : "Свернуть"}: ${row.name}`}
              aria-expanded={!row.collapsed}
              aria-pressed={undefined}
              icon={row.collapsed
                ? <ChevronRight size={16} aria-hidden="true" />
                : <ChevronDown size={16} aria-hidden="true" />}
              onClick={() => toggle(row.topicId)}
            />
          )}
          {row.name}
        </span>
      )),
    },
    {
      key: "plot",
      header: unit === "points" ? "Распределение результатов, баллы" : (
        <span className="tb-topics__axis">
          <span>Распределение результатов</span>
          <BoxPlotAxis />
        </span>
      ),
      width: "34%",
      render: (row: Row) => {
        // In points the scale ends at the maximum of the topic: without one there is nowhere to
        // put the line.
        const threshold = unit === "percent" ? row.threshold : row.maxPoints && row.thresholdPoints;
        return (
          <BoxPlot
            title={row.name}
            series={[{ id: "all", spread: unit === "percent" ? row.percents : row.points }]}
            max={unit === "percent" ? 100 : row.maxPoints?.max ?? 0}
            unit={unit === "percent" ? "%" : ""}
            showRange={unit === "points" && row.maxPoints !== null}
            // Passages judged by different thresholds have no single line to draw.
            threshold={threshold && threshold.min === threshold.max ? threshold.max : null}
            minObservations={minObservations}
            emptyLabel="вопросы темы не выдавались"
          />
        );
      },
    },
    {
      key: "sample",
      header: <TermHint entry="topicPassages" />,
      width: "11%",
      align: "center" as const,
      numeric: true,
      render: (row: Row) => NUMBER.format(row.inSample),
    },
    {
      key: "mean",
      header: <TermHint entry="topicMean" />,
      width: "11%",
      align: "center" as const,
      numeric: true,
      render: (row: Row) => measured(row, <MeanResult row={row} unit={unit} />),
    },
    {
      key: "reached",
      header: <TermHint entry="topicReached" />,
      width: "11%",
      align: "center" as const,
      numeric: true,
      // Without a threshold there is nothing to reach, however many passages there are.
      render: (row: Row) => (row.passedShare === null ? "—" : measured(row, percent(row.passedShare))),
    },
    {
      key: "threshold",
      header: "Порог темы",
      width: "9%",
      align: "center" as const,
      numeric: true,
      render: (row: Row) => rangeText(unit === "percent" ? row.threshold : row.thresholdPoints, unit),
    },
  ];

  return (
    <Card>
      <CardHeader
        title="Темы и подтемы"
        subtitle="Результаты завершённых прохождений"
        trail={(
          <SegmentedControl
            size="s"
            aria-label="Единицы результата"
            value={unit}
            onChange={value => setUnit(value as Unit)}
            items={[{ value: "percent", label: "В процентах" }, { value: "points", label: "В баллах" }]}
          />
        )}
      />
      <CardBody>
        <Stack gap={4}>
          <Stack direction="row" justify="between" align="center" gap={2} wrap>
            <BoxPlotLegend thresholdLabel="порог темы" />
            <Stack direction="row" align="center" gap={1}>
              <Button
                variant="ghost"
                size="s"
                leadingIcon={<Info size={14} aria-hidden="true" />}
                onClick={() => setHelpOpen(true)}
              >
                Как читать график?
              </Button>
              {nested.length > 0 && (
                <Button
                  variant="ghost"
                  size="s"
                  leadingIcon={allCollapsed
                    ? <ChevronsUpDown size={14} aria-hidden="true" />
                    : <ChevronsDownUp size={14} aria-hidden="true" />}
                  onClick={() => setCollapsed(new Set(allCollapsed ? [] : nested))}
                >
                  {allCollapsed ? "Развернуть все" : "Свернуть все"}
                </Button>
              )}
            </Stack>
          </Stack>
          <DataGrid
            className="tb-topics"
            columns={columns}
            rows={rowsOf(topics, collapsed)}
            rowKey={row => row.key}
            emptyMessage="В тесте нет тем с вопросами"
          />
        </Stack>
      </CardBody>
      <HowToReadBoxPlot open={helpOpen} onClose={() => setHelpOpen(false)} />
    </Card>
  );
}
