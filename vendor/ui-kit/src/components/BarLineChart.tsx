/**
 * @module components/BarLineChart
 * @description Amount and rate over time on one field: bars on the left scale, a line on the right
 * one, `0 – 100 %`.
 *
 * Two scales on one field invite reading their crossings, which mean nothing. So the bars never
 * rise above the lower half (the left scale ends at twice a round number), and every label wears
 * the colour of its own scale. Without the line the bars take the whole height.
 *
 * The line breaks where there is no rate: a gap is the truth, and a point at zero would be a
 * failure nobody had. Every column is focusable: the hint opens on hover and from the keyboard,
 * and the same numbers are the accessible name of the column.
 */
import React, { forwardRef, useRef, useState } from 'react';
import { cn } from '../utils';
import { useMeasuredWidth } from './Charts';
import { Popover } from './Popover';

/** One column of the chart. */
export interface BarLinePoint {
  id: string;
  /** Full name: heads the hint and the accessible name. */
  label: string;
  /** Short name under the axis. */
  axisLabel: string;
  /** Keep this axis label when the labels have to be thinned out, e.g. the first month of a year. */
  major?: boolean;
  /** Amount — the height of the bar. */
  bar: number;
  /** Rate in percent; `null` — there is none, and the line breaks. */
  line: number | null;
  /** Rows of the hint: name and value. */
  details?: ReadonlyArray<readonly [string, string]>;
}

export interface BarLineChartProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  /** What the chart is about — its accessible name. */
  title: string;
  points: readonly BarLinePoint[];
  /** Legend of the bars. */
  barName: string;
  /** Legend of the line; without it the chart has bars only. */
  lineName?: string;
  /** Height of the field with the axis, px. */
  height?: number;
  /** viewBox width until the first measurement lands. */
  width?: number;
}

const PAD = { top: 26, bottom: 28, left: 48, right: 56 };
/** With more columns than this the numbers stay in the hint only. */
const MAX_LABELLED = 14;
/** The widest value label («100 %») with a gap, px. */
const LABEL_W = 42;
/** Approximate width of a character of an axis label, px. */
const CHAR_W = 6.5;
/** Gap between neighbouring axis labels, px. */
const LABEL_GAP = 8;
/** Widest bar, px. */
const MAX_BAR_W = 64;

/** Steps of a round scale within one decade. */
const ROUND = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/**
 * The nearest round whole number not below the value.
 *
 * @param value the largest bar
 * @param even whether half of the result has to be whole too — the middle of the scale is labelled
 */
function roundUp(value: number, even: boolean): number {
  if (value <= 1) return even ? 2 : 1;
  const decade = 10 ** Math.floor(Math.log10(value));
  const step = ROUND.find(s => {
    const end = Math.round(s * decade * 10) / 10;
    return end >= value && Number.isInteger(even ? end / 2 : end);
  });
  return Math.round((step ?? 10) * decade);
}

/**
 * Indices of the axis labels that fit: the major ones first, the rest evenly after each of them.
 *
 * @param points columns of the chart
 * @param column width of a column, px
 */
function shownLabels(points: readonly BarLinePoint[], column: number): Set<number> {
  const width = (i: number) => points[i].axisLabel.length * CHAR_W + LABEL_GAP;
  const fits = (i: number, j: number) => Math.abs(i - j) * column >= (width(i) + width(j)) / 2;
  const shown = new Set<number>();
  const place = (i: number) => {
    if ([...shown].every(j => fits(i, j))) shown.add(i);
  };

  points.forEach((point, i) => { if (point.major || i === 0) place(i); });
  const widest = Math.max(0, ...points.map((point, i) => (point.major ? 0 : width(i))));
  const step = Math.max(1, Math.ceil(widest / column));
  let anchor = 0;
  points.forEach((_, i) => {
    if (shown.has(i)) anchor = i;
    else if ((i - anchor) % step === 0) place(i);
  });
  return shown;
}

/** The focusable column and its hint. */
function Column({ point, x, width, top, height }: {
  point: BarLinePoint; x: number; width: number; top: number; height: number;
}) {
  const anchor = useRef<SVGRectElement | null>(null);
  const [open, setOpen] = useState(false);
  const details = point.details ?? [];

  return (
    <g
      className="ou-barline__column"
      role="img"
      aria-label={[point.label, ...details.map(([name, value]) => `${name}: ${value}`)].join('. ')}
      tabIndex={0}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      <rect className="ou-barline__hit" x={x + 1} y={top} width={Math.max(width - 2, 1)} height={height} rx={4} />
      {/* The hint hangs from the middle of the field: below the column it would leave the chart. */}
      <rect ref={anchor} className="ou-barline__anchor" x={x} y={top + height / 2} width={width} height={1} />
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchor as unknown as React.RefObject<HTMLElement | null>}
        chrome={false}
        arrow={false}
        closeOnOutside={false}
        // The column already carries the same numbers as its accessible name.
        aria-hidden="true"
        className="ou-boxplot__hint ou-barline__hint"
      >
        <span className="ou-boxplot__hint-title">{point.label}</span>
        {details.map(([name, value]) => (
          <span key={name} className="ou-chart__tooltip-row">
            <span>{name}</span>
            <span>{value}</span>
          </span>
        ))}
      </Popover>
    </g>
  );
}

/**
 * Bars and a line over the same columns.
 *
 * @example
 * <BarLineChart title="Динамика" barName="прохождений, шкала слева" lineName="доля успешных, шкала справа" points={points} />
 */
export const BarLineChart = forwardRef<HTMLDivElement, BarLineChartProps>(({
  title, points, barName, lineName, height = 264, width: widthFallback = 600, className, ...rest
}, ref) => {
  const [width, attach] = useMeasuredWidth(widthFallback, ref);
  const hasLine = lineName !== undefined;
  const left = PAD.left;
  const right = width - (hasLine ? PAD.right : PAD.left / 2);
  const top = PAD.top;
  const bottom = height - PAD.bottom;
  const innerH = bottom - top;
  const column = (right - left) / Math.max(points.length, 1);
  const barW = Math.min(column * 0.56, MAX_BAR_W);
  const center = (i: number) => left + column * (i + 0.5);

  const round = roundUp(Math.max(0, ...points.map(point => point.bar)), !hasLine);
  const barMax = hasLine ? round * 2 : round;
  const barY = (value: number) => bottom - (value / barMax) * innerH;
  const lineY = (value: number) => bottom - (Math.min(100, Math.max(0, value)) / 100) * innerH;
  const barTicks = [0, barMax / 2, barMax];

  const labelled = points.length <= MAX_LABELLED && column >= LABEL_W;
  const axisLabels = shownLabels(points, column);

  /** The count stands over its bar; where the line or its label is there — at the foot of the bar. */
  const countY = (point: BarLinePoint) => {
    const barTop = barY(point.bar);
    if (hasLine && point.line !== null) {
      const y = lineY(point.line);
      if (barTop - 20 < y + 8 && barTop - 2 > y - 26) return bottom - 6;
    }
    return barTop - 6;
  };

  let path = '';
  let drawing = false;
  points.forEach((point, i) => {
    if (point.line === null) {
      drawing = false;
      return;
    }
    path += `${drawing ? 'L' : 'M'} ${center(i).toFixed(1)} ${lineY(point.line).toFixed(1)} `;
    drawing = true;
  });

  return (
    <div ref={attach} className={cn('ou-barline', className)} {...rest}>
      {hasLine && (
        <div className="ou-chart__legend">
          <span className="ou-chart__legend-item">
            <span className="ou-chart__legend-swatch ou-barline__swatch--bar" />{barName}
          </span>
          <span className="ou-chart__legend-item">
            <span className="ou-chart__legend-swatch ou-barline__swatch--line" />{lineName}
          </span>
        </div>
      )}
      <svg className="ou-chart__svg" viewBox={`0 0 ${width} ${height}`} role="group" aria-label={title}>
        <g aria-hidden="true">
          {[0, 0.5, 1].map(share => (
            <line
              key={share}
              className={share === 0 ? 'ou-chart__grid-strong' : 'ou-chart__grid'}
              x1={left} x2={right} y1={bottom - share * innerH} y2={bottom - share * innerH}
            />
          ))}
          <g className={cn('ou-chart__axis-y', hasLine && 'ou-barline__ink--bar')}>
            {barTicks.map(tick => (
              <text key={tick} x={left - 8} y={barY(tick)} textAnchor="end" dominantBaseline="middle">{tick}</text>
            ))}
          </g>
          {hasLine && (
            <g className="ou-chart__axis-y ou-barline__ink--line">
              {[0, 50, 100].map(tick => (
                <text key={tick} x={right + 8} y={lineY(tick)} textAnchor="start" dominantBaseline="middle">
                  {`${tick}\u00a0%`}
                </text>
              ))}
            </g>
          )}
          <g className="ou-chart__axis-x">
            {points.map((point, i) => axisLabels.has(i) && (
              <text key={point.id} x={center(i)} y={height - 10} textAnchor="middle">{point.axisLabel}</text>
            ))}
          </g>
          {points.map((point, i) => point.bar > 0 && (
            <rect
              key={point.id}
              className={cn('ou-barline__bar', hasLine && 'ou-barline__bar--soft')}
              x={center(i) - barW / 2} width={barW} y={barY(point.bar)} height={bottom - barY(point.bar)}
            />
          ))}
          {path && <path className="ou-chart__line ou-barline__line" d={path.trim()} />}
          {points.map((point, i) => point.line !== null && (
            <circle key={point.id} className="ou-chart__dot ou-barline__dot" cx={center(i)} cy={lineY(point.line)} r={4} />
          ))}
          {labelled && points.map((point, i) => (
            <text
              key={point.id}
              className={cn('ou-chart__label', 'ou-barline__label', hasLine && 'ou-barline__ink--bar')}
              x={center(i)} y={countY(point)} textAnchor="middle"
            >
              {point.bar}
            </text>
          ))}
          {labelled && points.map((point, i) => point.line !== null && (
            <text
              key={point.id}
              className="ou-chart__label ou-barline__label ou-barline__ink--line"
              x={center(i)} y={lineY(point.line) - 10} textAnchor="middle"
            >
              {`${Math.round(point.line)}\u00a0%`}
            </text>
          ))}
        </g>
        {points.map((point, i) => (
          <Column key={point.id} point={point} x={left + column * i} width={column} top={top} height={innerH} />
        ))}
      </svg>
    </div>
  );
});
BarLineChart.displayName = 'BarLineChart';
