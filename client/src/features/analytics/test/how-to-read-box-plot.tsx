/**
 * @module features/analytics/test/how-to-read-box-plot
 * @description Help window of the box plot: a labelled sample and what each part of it means
 * (wireframe approved/analytics-boxplot.html). The sample is drawn with the classes of `BoxPlot`,
 * so it cannot come to look different from the plots it explains.
 */
import { Button, ModalDialog, Stack, Text } from "@skillum/ui-kit";

/** The sample: a result far below the rest, so that every part of the plot is present. */
const SAMPLE = { outlier: 4, low: 30, q1: 59, median: 74.5, q3: 83.5, high: 94, threshold: 37 };

/** Labels of the sample: position in percent of the scale, text and baseline. */
const LABELS: ReadonlyArray<readonly [number, string, number]> = [
  [SAMPLE.threshold, "порог темы", 14],
  [SAMPLE.median, "медиана", 32],
  [SAMPLE.outlier, "выброс", 66],
  [(SAMPLE.low + SAMPLE.q1) / 2, "ус", 66],
  [SAMPLE.q1, "Q1", 66],
  [SAMPLE.q3, "Q3", 66],
  [(SAMPLE.high + SAMPLE.q3) / 2 + 1, "ус", 66],
];

/** Parts of the plot and their meaning. */
const PARTS: ReadonlyArray<readonly [string, string]> = [
  ["Ящик", "Средняя половина результатов: от нижнего квартиля Q1 до верхнего Q3. Четверть прохождений ниже ящика, четверть — выше."],
  ["Медиана", "Половина прохождений не выше этой черты, половина — не ниже."],
  ["Усы", "Крайние результаты не дальше полутора длин ящика от его границ."],
  ["Выбросы", "Результаты за усами. Из среднего и медианы они не исключаются."],
  ["Порог темы", "Проходной результат темы. Нет порога — нет и черты."],
];

/** Middle line of the sample box, px. */
const Y = 44;

/** Properties of the window. */
export interface HowToReadBoxPlotProps {
  open: boolean;
  onClose: () => void;
}

/**
 * «Как читать график».
 *
 * @param props visibility and the way to close
 * @returns the help window
 */
export function HowToReadBoxPlot({ open, onClose }: HowToReadBoxPlotProps) {
  const { outlier, low, q1, median, q3, high, threshold } = SAMPLE;
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Как читать график"
      footer={<Button onClick={onClose}>Закрыть</Button>}
    >
      <Stack gap={4}>
        <div className="tb-howplot">
          <svg
            width="100%"
            height="116"
            role="img"
            aria-label="Образец графика: выброс, усы, ящик между квартилями, медиана и порог темы"
          >
            {[0, 50, 100].map(tick => (
              <line key={tick} className="ou-chart__grid" x1={`${tick}%`} x2={`${tick}%`} y1="0" y2="96" />
            ))}
            <g className="ou-boxplot__series--1">
              <line className="ou-boxplot__whisker" x1={`${low}%`} x2={`${q1}%`} y1={Y} y2={Y} />
              <line className="ou-boxplot__whisker" x1={`${q3}%`} x2={`${high}%`} y1={Y} y2={Y} />
              <line className="ou-boxplot__whisker" x1={`${low}%`} x2={`${low}%`} y1={Y - 4} y2={Y + 4} />
              <line className="ou-boxplot__whisker" x1={`${high}%`} x2={`${high}%`} y1={Y - 4} y2={Y + 4} />
              <rect className="ou-boxplot__box" x={`${q1}%`} width={`${q3 - q1}%`} y={Y - 6} height="12" rx="2" />
              <line className="ou-boxplot__median" x1={`${median}%`} x2={`${median}%`} y1={Y - 7} y2={Y + 7} />
              <circle className="ou-boxplot__outlier" cx={`${outlier}%`} cy={Y} r="3" />
            </g>
            <line className="ou-boxplot__threshold" x1={`${threshold}%`} x2={`${threshold}%`} y1="22" y2="76" />
            {LABELS.map(([at, text, y]) => (
              <text key={`${text}-${at}`} className="ou-boxplot__tick" x={`${at}%`} y={y} textAnchor="middle">{text}</text>
            ))}
            <text className="ou-boxplot__tick" x="0" y="112">0 %</text>
            <text className="ou-boxplot__tick" x="50%" y="112" textAnchor="middle">50 %</text>
            <text className="ou-boxplot__tick" x="100%" y="112" textAnchor="end">100 %</text>
          </svg>
        </div>
        <dl className="tb-howplot__parts">
          {PARTS.map(([name, meaning]) => (
            <div key={name} className="tb-howplot__part">
              <dt>{name}</dt>
              <dd>{meaning}</dd>
            </div>
          ))}
        </dl>
        <Text variant="body-s" tone="muted">
          Ящик может сжаться в черту: у большинства прохождений один и тот же результат.
        </Text>
      </Stack>
    </ModalDialog>
  );
}
