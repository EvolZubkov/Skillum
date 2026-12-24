/**
 * @module features/analytics/test/score-distribution
 * @description PRD-56 FR-13a: распределение результатов теста.
 *
 * Цвет столбика говорит о сдаваемости корзины, поэтому подпись обязана назвать сам проходной
 * балл: без него читателю не с чем соотнести красное и зелёное. Там, где порога нет, об этом
 * сказано словами — одноцветные столбики без объяснения выглядят сломанной диаграммой, а не
 * опросником, который ничего не оценивает.
 */
import { BarChart, Card, CardBody, CardHeader, Text } from "@skillum/ui-kit";

import { pluralize } from "@/lib/i18n";
import type { PassMark } from "@shared/analytics/pass-mark";

import { percent } from "../format";
import { emptySelectionText, type SelectionSize } from "./empty-selection";

/** Корзина распределения — то, что отдаёт `GET /api/analytics/tests/:testId`. */
export interface ScoreBucketView {
  label: string;
  from: number;
  to: number;
  count: number;
  share: number;
  tone: "error" | "warning" | "success" | "neutral";
  holdsThreshold: boolean;
}

export interface ScoreDistributionProps {
  buckets: ScoreBucketView[];
  /** Сколько завершённых прохождений попало в гистограмму. */
  completed: number;
  /** Проходной балл в процентах; `null` — рисовать вертикалью нечего. */
  thresholdPercent: number | null;
  /** What decides the verdict: names the pass mark that has no place on the percent scale. */
  passMark?: PassMark;
  /** The result of an adaptive test is the level reached, not a percent. */
  adaptive?: boolean;
  /** The test grades no answers: there is nothing to distribute. */
  measurement?: boolean;
  selection: SelectionSize;
}

/** Why there is no distribution at all; `null` — there is one. */
function absenceOf({ buckets, completed, adaptive, measurement, selection }: ScoreDistributionProps): string | null {
  if (completed === 0) return emptySelectionText(selection);
  if (measurement) return "Этот тест не оценивает ответы — распределять нечего.";
  if (adaptive) return "Результат адаптивного теста — уровень, а не процент.";
  // Пустая сетка без объяснения читается как поломка экрана.
  return buckets.every(bucket => bucket.count === 0)
    ? "У прохождений этого теста нет результата в процентах: распределять нечего."
    : null;
}

/**
 * Names what the passages were judged by.
 *
 * @param thresholdPercent the pass mark drawn on the chart, if there is one
 * @param passMark what decides the verdict of the test
 * @returns the second half of the card caption
 */
function passMarkText(thresholdPercent: number | null, passMark?: PassMark): string {
  if (thresholdPercent !== null) return `проходной балл ${percent(thresholdPercent)}`;
  if (passMark?.kind === "topics") return "сдачу решают темы, а не общий результат";
  if (passMark?.kind === "points") {
    const { value } = passMark;
    // A fraction always takes the genitive singular: «12,5 балла».
    const unit = Number.isInteger(value) ? pluralize(value, "балл", "балла", "баллов") : "балла";
    return `проходной балл ${value.toLocaleString("ru-RU")} ${unit}`;
  }
  return "проходного балла нет: тест не выносит вердикта";
}

/** Цвет корзины — токеном дизайн-системы: тон задан расчётом, а не порядком столбика. */
const TONE_COLOR: Record<ScoreBucketView["tone"], string> = {
  error: "var(--ou-error-default)",
  warning: "var(--ou-warning-default)",
  success: "var(--ou-success-default)",
  neutral: "var(--ou-accent-default)",
};

/**
 * Ось долей с круглыми делениями (план сверки 5.9).
 *
 * Без неё диаграмма делила ось на четыре равных шага от самого высокого столбика: при 37 %
 * деления выходили 9,25 / 18,5 / 27,75 %, не помещались в левое поле и обрезались («.75 %»).
 * Верх оси — ближайшее сверху кратное шагу, шаг — 5, 10 или 20 пунктов по высоте столбиков,
 * как в эскизе: деления читаются целыми процентами.
 *
 * Над самым высоким столбиком оставлено не меньше полшага: подпись «37 %» ставится НАД
 * столбиком, и при верхе оси 40 % ей не хватало места — диаграмма прижимала её к краю и красила
 * белым, как подпись внутри столбика, и на белом фоне она пропадала (приёмка 5.9).
 *
 * @param top высота самого высокого столбика, %
 * @returns верх оси и деления
 */
export function shareAxis(top: number): { max: number; ticks: number[] } {
  const step = top <= 20 ? 5 : top <= 50 ? 10 : 20;
  const max = Math.min(100, Math.max(step, Math.ceil((top + step / 2) / step) * step));
  const ticks: number[] = [];
  for (let value = 0; value <= max; value += step) ticks.push(value);
  return { max, ticks };
}

/**
 * «Распределение результатов».
 *
 * @param props корзины, объём выборки, проходной балл и вид теста
 * @returns карточка с диаграммой либо с причиной, почему её нет
 */
export function ScoreDistribution(props: ScoreDistributionProps) {
  const { buckets, completed, thresholdPercent, passMark } = props;
  const absence = absenceOf(props);
  const subtitle = [
    `${completed} ${pluralize(completed, "завершённое прохождение", "завершённых прохождения", "завершённых прохождений")}`,
    passMarkText(thresholdPercent, passMark),
  ].join(" · ");

  const axis = shareAxis(Math.max(0, ...buckets.map(bucket => Math.round(bucket.share))));

  return (
    <Card>
      <CardHeader title="Распределение результатов" subtitle={absence === null ? subtitle : undefined} />
      <CardBody>
        {absence !== null ? (
          <Text tone="muted">{absence}</Text>
        ) : (
          <BarChart
            height={260}
            yMax={axis.max}
            yTickValues={axis.ticks}
            categories={buckets.map(bucket => bucket.label)}
            series={[{
              id: "share",
              label: "Доля прохождений",
              data: buckets.map(bucket => Math.round(bucket.share)),
              color: TONE_COLOR.neutral,
              colors: buckets.map(bucket => TONE_COLOR[bucket.tone]),
              labels: "outside",
              labelFormat: value => percent(value),
            }]}
            yTickFormat={value => percent(value)}
            // FR-13a: порог, не кратный ширине корзины, проходит ВНУТРИ столбика — и показать
            // его можно только вертикалью на своём месте. Позиция — доля шкалы 0…100 %,
            // потому что корзины покрывают её целиком и равными долями.
            xMarker={thresholdPercent === null ? undefined : {
              position: thresholdPercent / 100,
              label: `порог ${percent(thresholdPercent)}`,
            }}
          />
        )}
      </CardBody>
    </Card>
  );
}
