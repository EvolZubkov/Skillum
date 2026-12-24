/**
 * @module components/BoxPlot
 * @description Horizontal box plot: one line per group, up to four groups on a common scale.
 *
 * The component draws a READY summary and counts nothing: the method of quartiles, the reach of the
 * whiskers and the selection behind the numbers belong to the caller. What it does decide is the
 * minimum of observations below which a box would be a drawing of chance — there it says so in
 * words and leaves the minimum and the maximum in the hint.
 *
 * Coordinates are percentages of the SVG width, so nothing is measured and the plot follows its
 * column at any width. Every line is focusable: the hint opens on hover and from the keyboard, and
 * the same numbers are the accessible name of the line.
 */
import React, { forwardRef, useRef, useState } from 'react';
import { cn } from '../utils';
import { Popover } from './Popover';

/** Summary of a distribution, ready to be drawn. */
export interface BoxPlotSpread {
  /** Number of observations. */
  n: number;
  min: number;
  q1: number;
  median: number;
  mean: number;
  q3: number;
  max: number;
  whiskerLow: number;
  whiskerHigh: number;
  /** Values beyond the whiskers, ascending; equal ones are one record with the count. */
  outliers: ReadonlyArray<{ value: number; count: number }>;
}

/** Colour of a group. */
export type BoxPlotTone = 1 | 2 | 3 | 4;

/** One line of the plot. */
export interface BoxPlotSeries {
  id: string;
  /** Name of the group; a single unnamed line needs none. */
  label?: string;
  /** Summary; `null` — there were no observations. */
  spread: BoxPlotSpread | null;
  /** Colour of the group; by default the place of the line gives it. */
  tone?: BoxPlotTone;
}

export interface BoxPlotProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  /** What the row is about; heads the hint and the accessible name. */
  title: string;
  /** Up to four groups, in the order of the legend. */
  series: readonly BoxPlotSeries[];
  /** Upper end of the scale; the lower one is zero. */
  max?: number;
  /** Positions of the grid lines. Defaults to the ends and the middle of the scale. */
  ticks?: readonly number[];
  /** Threshold line across all the groups; `null` — there is none. */
  threshold?: number | null;
  /** Unit after a number, e.g. `%`; an empty string for points. */
  unit?: string;
  /** Print the ends of the scale beside the plot — for rows that have scales of their own. */
  showRange?: boolean;
  /** Fewer observations than this get words instead of a box. */
  minObservations?: number;
  /** What to say about a line without observations. */
  emptyLabel?: string;
}

/** The palette has four colours, and a fifth line would repeat one of them. */
const MAX_SERIES = 4;
/** Distance between the lines, px. */
const LINE = 20;
/** Space above and below the lines, px. */
const PAD = 2;
/** More distinct outliers than this are named by their range. */
const MAX_NAMED_OUTLIERS = 3;

const NUMBER = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

/** Number with its unit. */
function valueText(value: number, unit: string): string {
  return unit ? `${NUMBER.format(value)} ${unit}` : NUMBER.format(value);
}

/** «прохождение» after a number. */
function passagesWord(n: number): string {
  const tens = n % 100;
  const ones = n % 10;
  if (ones === 1 && tens !== 11) return 'прохождение';
  if (ones >= 2 && ones <= 4 && (tens < 12 || tens > 14)) return 'прохождения';
  return 'прохождений';
}

/** Total number of outliers, repeated values included. */
function outlierCount(spread: BoxPlotSpread): number {
  return spread.outliers.reduce((sum, outlier) => sum + outlier.count, 0);
}

/** Outliers for the hint: the count with the values, or with their range when there are many. */
function outliersText(spread: BoxPlotSpread, unit: string): string {
  const { outliers } = spread;
  if (outliers.length === 0) return 'нет';
  const values = outliers.length > MAX_NAMED_OUTLIERS
    ? `от ${NUMBER.format(outliers[0].value)} до ${valueText(outliers[outliers.length - 1].value, unit)}`
    : outliers.map(outlier => valueText(outlier.value, unit)).join(', ');
  return `${outlierCount(spread)}: ${values}`;
}

/** Rows of the hint: name and value. */
function hintRows(
  spread: BoxPlotSpread, enough: boolean, threshold: number | null, unit: string,
): Array<[string, string]> {
  const text = (value: number) => valueText(value, unit);
  const range = (low: number, high: number) => `${NUMBER.format(low)} – ${text(high)}`;
  return [
    ['Прохождений', NUMBER.format(spread.n)],
    ...(enough ? [
      ['Среднее', text(spread.mean)],
      ['Медиана', text(spread.median)],
      ['Нижний квартиль, Q1', text(spread.q1)],
      ['Верхний квартиль, Q3', text(spread.q3)],
      ['Границы усов', range(spread.whiskerLow, spread.whiskerHigh)],
      ['Выбросы', outliersText(spread, unit)],
    ] as Array<[string, string]> : []),
    ['Минимум, максимум', range(spread.min, spread.max)],
    ...(threshold === null ? [] : [['Порог', text(threshold)] as [string, string]]),
  ];
}

/** The same numbers in one sentence — the accessible name of a line. */
function describe(
  title: string, series: BoxPlotSeries, enough: boolean, threshold: number | null, unit: string, emptyLabel: string,
): string {
  const { spread } = series;
  const text = (value: number) => valueText(value, unit);
  const span = (low: number, high: number) => `от ${NUMBER.format(low)} до ${text(high)}`;
  let body: string;
  if (!spread) body = emptyLabel.charAt(0).toUpperCase() + emptyLabel.slice(1);
  else if (!enough) body = `Мало данных, прохождений ${NUMBER.format(spread.n)}`;
  else {
    body = `Прохождений ${NUMBER.format(spread.n)}, среднее ${text(spread.mean)}, медиана ${text(spread.median)}, `
      + `средняя половина ${span(spread.q1, spread.q3)}, усы ${span(spread.whiskerLow, spread.whiskerHigh)}, `
      + `выбросов ${outlierCount(spread)}`;
  }
  return [title, series.label, body, threshold === null ? null : `Порог ${text(threshold)}`]
    .filter(Boolean).join('. ');
}

/** The focusable line: words instead of a box where there is none, and the hint. */
function BoxPlotLine({ title, series, index, enough, threshold, unit, emptyLabel }: {
  title: string; series: BoxPlotSeries; index: number; enough: boolean;
  threshold: number | null; unit: string; emptyLabel: string;
}) {
  const anchor = useRef<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const { spread } = series;
  const name = describe(title, series, enough, threshold, unit, emptyLabel);
  const lineClass = cn('ou-boxplot__line', `ou-boxplot__line--${index + 1}`);

  if (!spread) {
    return (
      <span className={lineClass} role="img" aria-label={name}>
        <span className="ou-boxplot__note">{emptyLabel}</span>
      </span>
    );
  }

  return (
    <span
      ref={anchor}
      className={lineClass}
      role="img"
      aria-label={name}
      tabIndex={0}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {!enough && (
        <span className="ou-boxplot__note">
          {`мало данных · ${NUMBER.format(spread.n)} ${passagesWord(spread.n)}`}
        </span>
      )}
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchor}
        chrome={false}
        arrow={false}
        closeOnOutside={false}
        // The line already carries the same numbers as its accessible name.
        aria-hidden="true"
        className="ou-boxplot__hint"
      >
        <span className="ou-boxplot__hint-title">{title}</span>
        {series.label && <span className="ou-boxplot__hint-sub">{series.label}</span>}
        {hintRows(spread, enough, threshold, unit).map(([label, value]) => (
          <span key={label} className="ou-chart__tooltip-row">
            <span>{label}</span>
            <span>{value}</span>
          </span>
        ))}
      </Popover>
    </span>
  );
}

/**
 * Horizontal box plot of one table row.
 *
 * @example
 * <BoxPlot title="Право" series={[{ id: 'all', spread }]} threshold={70} />
 */
export const BoxPlot = forwardRef<HTMLDivElement, BoxPlotProps>(({
  title, series, max = 100, ticks, threshold = null, unit = '%', showRange = false,
  minObservations = 10, emptyLabel = 'нет прохождений', className, ...rest
}, ref) => {
  const lines = series.slice(0, MAX_SERIES);
  const height = lines.length * LINE + PAD * 2;
  // A degenerate scale must not divide by zero, and a value beyond it must not leave the plot.
  const scale = max > 0 ? max : 1;
  const share = (value: number) => Math.min(100, Math.max(0, (value / scale) * 100));
  /** Percent for an SVG attribute, without the tail of binary fractions. */
  const pct = (value: number) => `${Number(value.toFixed(2))}%`;
  const at = (value: number) => pct(share(value));
  const isEnough = (spread: BoxPlotSpread | null) => spread !== null && spread.n >= minObservations;

  const whisker = (from: number, to: number, end: number, y: number) => (
    <>
      <line className="ou-boxplot__whisker" x1={at(from)} x2={at(to)} y1={y} y2={y} />
      <line className="ou-boxplot__whisker" x1={at(end)} x2={at(end)} y1={y - 4} y2={y + 4} />
    </>
  );

  const plot = (
    <div className="ou-boxplot__plot">
      <svg className="ou-boxplot__svg" width="100%" height={height} aria-hidden="true">
        {(ticks ?? [0, scale / 2, scale]).map(tick => (
          <line key={tick} className="ou-chart__grid" x1={at(tick)} x2={at(tick)} y1={0} y2={height} />
        ))}
        {lines.map(({ id, spread, tone }, index) => {
          if (!spread || !isEnough(spread)) return null;
          const y = PAD + LINE * index + LINE / 2;
          return (
            <g key={id} className={`ou-boxplot__series--${tone ?? index + 1}`}>
              {/* A compressed box may leave the whisker inside itself: there is nothing to draw. */}
              {spread.whiskerLow < spread.q1 && whisker(spread.whiskerLow, spread.q1, spread.whiskerLow, y)}
              {spread.whiskerHigh > spread.q3 && whisker(spread.q3, spread.whiskerHigh, spread.whiskerHigh, y)}
              <rect
                className="ou-boxplot__box"
                x={at(spread.q1)} width={pct(share(spread.q3) - share(spread.q1))}
                y={y - 6} height={12} rx={2}
              />
              <line
                className="ou-boxplot__median"
                x1={at(spread.median)} x2={at(spread.median)} y1={y - 7} y2={y + 7}
              />
              {spread.outliers.map(({ value }) => (
                <circle key={value} className="ou-boxplot__outlier" cx={at(value)} cy={y} r={3} />
              ))}
            </g>
          );
        })}
        {threshold !== null && (
          <line className="ou-boxplot__threshold" x1={at(threshold)} x2={at(threshold)} y1={0} y2={height} />
        )}
      </svg>
      {lines.map((line, index) => (
        <BoxPlotLine
          key={line.id} title={title} series={line} index={index} enough={isEnough(line.spread)}
          threshold={threshold} unit={unit} emptyLabel={emptyLabel}
        />
      ))}
    </div>
  );

  return (
    <div ref={ref} className={cn('ou-boxplot', className)} {...rest}>
      {showRange && <span className="ou-boxplot__range ou-boxplot__range--min">0</span>}
      {plot}
      {showRange && <span className="ou-boxplot__range">{NUMBER.format(max)}</span>}
    </div>
  );
});
BoxPlot.displayName = 'BoxPlot';

export interface BoxPlotAxisProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Upper end of the scale — the same as of the plots below. */
  max?: number;
  /** Positions of the labels — the same as the `ticks` of the plots below. */
  ticks?: readonly number[];
  unit?: string;
}

/** Labels of a scale shared by several plots; stands in the header of their column. */
export const BoxPlotAxis = forwardRef<HTMLDivElement, BoxPlotAxisProps>(({
  max = 100, ticks, unit = '%', className, ...rest
}, ref) => (
  <div ref={ref} className={cn('ou-boxplot__axis', className)} {...rest}>
    <svg className="ou-boxplot__svg" width="100%" height="16" aria-hidden="true">
      {(ticks ?? [0, max / 2, max]).map(tick => (
        <text key={tick} className="ou-boxplot__tick" x={`${(tick / (max || 1)) * 100}%`} y="12" textAnchor="middle">
          {valueText(tick, unit)}
        </text>
      ))}
    </svg>
  </div>
));
BoxPlotAxis.displayName = 'BoxPlotAxis';

export interface BoxPlotLegendProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Groups in the order of `series`. Without them the legend explains the parts of the plot. */
  groups?: ReadonlyArray<{ id: string; label: React.ReactNode; tone?: BoxPlotTone }>;
  /** Name of the threshold line; `null` — the plots have none. */
  thresholdLabel?: React.ReactNode;
}

/** Parts of the plot and the key that draws each of them. */
const PARTS = [
  ['box', 'средняя половина результатов'],
  ['median', 'медиана'],
  ['whisker', 'усы'],
  ['outlier', 'выбросы'],
] as const;

/** Legend: the groups when there are several, otherwise the parts of the plot. */
export const BoxPlotLegend = forwardRef<HTMLDivElement, BoxPlotLegendProps>(({
  groups, thresholdLabel = 'порог', className, ...rest
}, ref) => (
  <div ref={ref} className={cn('ou-chart__legend', className)} {...rest}>
    {groups
      ? groups.slice(0, MAX_SERIES).map((group, index) => (
        <span key={group.id} className="ou-chart__legend-item">
          <span className={cn('ou-chart__legend-swatch', 'ou-boxplot__swatch', `ou-boxplot__series--${group.tone ?? index + 1}`)} />
          {group.label}
        </span>
      ))
      : PARTS.map(([part, label]) => (
        <span key={part} className="ou-chart__legend-item">
          <span className={cn('ou-boxplot__key', `ou-boxplot__key--${part}`, 'ou-boxplot__series--1')} />
          {label}
        </span>
      ))}
    {thresholdLabel !== null && (
      <span className="ou-chart__legend-item">
        <span className="ou-boxplot__key ou-boxplot__key--threshold" />
        {thresholdLabel}
      </span>
    )}
  </div>
));
BoxPlotLegend.displayName = 'BoxPlotLegend';
