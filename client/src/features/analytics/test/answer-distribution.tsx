/**
 * @module features/analytics/test/answer-distribution
 * @description Э4а UX-аудита аналитики: распределение ответов — одна разметка у всех типов вопросов
 * (эскиз approved/e4a-answer-distribution.html).
 *
 * Сжатый вид — ячейка таблицы «Вопросы»: число и процент у каждого варианта видны сразу, без
 * наведения и легенды (документ заказчика, 6.2; эскиз approved/analytics-questions.html). Полный вид
 * живёт на странице вопроса и берёт отсюда те же цвета, чтобы ответ узнавался на обоих экранах.
 *
 * Решения владельца 2026-10-04:
 *   - у каждого ответа свой цвет из палитры категорий дизайн-системы, и цвет закреплён за
 *     ВАРИАНТОМ (его местом в вопросе), а не за долей — иначе один ответ менял бы цвет от строки
 *     к строке и от среза к срезу;
 *   - верные варианты и засчитанные ответы — зелёным; у оцениваемого вопроса бирюзовый из палитры
 *     не берётся: рядом с зелёным он читается как «почти верно»;
 *   - «ещё N написаний» — серым: это сумма разных ответов, а не один ответ.
 *
 * У сопоставления, ранжирования и пропусков вариантов нет: полоса из двух отрезков — «верно» и
 * «неверно», — а под ней доля верных единиц с числами и худшая единица.
 *
 * Решение владельца 2026-10-04 (после приёмки): у вопросов с вариантами и написаниями ячейка —
 * горизонтальные полосы, по полосе на ответ, по убыванию доли. Полоса из отрезков показывала части
 * целого, но не давала сравнить ответы: отрезки начинаются в разных местах, и 34 % на глаз не
 * отличались от 41 %. У горизонтальных полос общее начало, и лидер виден сразу.
 */
import { ProgressStacked, Stack, Text } from "@skillum/ui-kit";

import { pluralize } from "@/lib/i18n";

import { countShare } from "../format";
import { num } from "./psychometrics-format";

/** Доля одного варианта в разбросе — то, что отдаёт сервер в `spread.options`. */
export interface SpreadOptionView {
  label: string;
  /** How many chose or wrote it; for an allocation — the points given to the statement. */
  count: number;
  /** Процент, 0-100 (у множественного выбора сумма больше ста). */
  share: number;
  /** Верен по эталону либо засчитан правилами; нет поля — оценки у ответа нет. */
  correct?: boolean;
  /** «Сценарий в ИС» (Э5б): исход прогона, которым назван вариант. */
  key?: string;
}

/** Разброс ответов вопроса (`spread`). */
export interface SpreadView {
  options: SpreadOptionView[];
  answered: number;
}

/** Одна единица разбора — пара, элемент или пропуск (`units.units[]`). */
export interface UnitView {
  index: number;
  label: string;
  reference: string | null;
  context?: string;
  /** How many answers have the unit right. */
  count: number;
  /** Доля 0-1. */
  share: number;
  bottomShare: number | null;
  topShare: number | null;
  mistake: { label: string; share: number } | null;
  place?: number;
  meanPlace?: number | null;
  meanShift?: number | null;
}

/** Разбор по единицам (`units`). */
export interface UnitsView {
  type: "matching" | "ranking" | "blanks";
  units: UnitView[];
  observations: number;
  /** Доля верных единиц, 0-1. */
  share: number;
  /** Right units over all judged ones: «655 из 964». */
  correctUnits: number;
  totalUnits: number;
  meanShift?: number | null;
}

/** Сводка свободного текста (`volume`). */
export interface VolumeView {
  answered: number;
  medianLength: number;
  minLength: number;
  maxLength: number;
}

/** Ответ в полосе: доля, цвет, подпись. */
export interface ColoredOption {
  label: string;
  /** Процент, 0-100. */
  share: number;
  color: string;
  correct?: boolean;
  /** Сумма нескольких ответов («ещё N написаний», «неверно») — серым. */
  rest?: boolean;
}

/** Палитра категорий дизайн-системы в порядке выдачи. Бирюзовый — последним. */
const PALETTE = [
  "var(--ou-cat-business)",
  "var(--ou-cat-bti)",
  "var(--ou-cat-digital)",
  "var(--ou-cat-b2c)",
  "var(--ou-cat-leadership)",
  "var(--ou-cat-b2b)",
  "var(--ou-cat-b2o)",
] as const;
const CORRECT = "var(--ou-success-default)";
const REST = "var(--ou-border-strong)";

/** Сколько написаний короткого ответа показывать поимённо, остальное — одной строкой. */
const WRITTEN_VISIBLE = 5;
/** Длина подписи варианта в сводке, дальше — многоточие. */
const SUMMARY_LABEL_MAX = 44;

/**
 * Раскрасить ответы: верные — зелёным, сумма — серым, остальные — по палитре в порядке
 * вариантов.
 *
 * @param options ответы в порядке вариантов вопроса
 * @returns ответы с цветами
 */
export function colorize(options: ReadonlyArray<Omit<ColoredOption, "color">>): ColoredOption[] {
  const graded = options.some(option => option.correct !== undefined);
  const palette = graded ? PALETTE.slice(0, PALETTE.length - 1) : PALETTE;
  let next = 0;
  return options.map(option => ({
    ...option,
    color: option.correct ? CORRECT : option.rest ? REST : palette[next++ % palette.length],
  }));
}

/** Строка ячейки: ответ и «число (процент)» словами экрана. */
export interface DistributionRow extends ColoredOption {
  value: string;
}

/** Что рисует ячейка: полосы, сводка текста или ничего. */
export type CompactModel =
  | {
    kind: "bar";
    options: ColoredOption[];
    /** Те же числа одной строкой: подпись под полосой единиц, у вариантов — экранному диктору. */
    summary: string;
    /**
     * Горизонтальные полосы — все ответы по убыванию доли. Нет — ячейка рисует одну полосу
     * «верно / неверно» с подписью (сопоставление, ранжирование, пропуски).
     */
    rows?: DistributionRow[];
  }
  | { kind: "volume"; summary: string };

/** Входные данные строки таблицы для сжатого вида. */
export interface CompactSource {
  questionType: string;
  spread?: SpreadView | null;
  units?: UnitsView | null;
  volume?: VolumeView | null;
}

function cut(label: string): string {
  return label.length > SUMMARY_LABEL_MAX ? `${label.slice(0, SUMMARY_LABEL_MAX).trimEnd()}…` : label;
}

/** Варианты с цветом и записью «число (процент)». */
type Counted = Omit<ColoredOption, "color"> & { count: number };

function withValue(options: readonly Counted[], unit?: string): DistributionRow[] {
  return colorize(options).map((option, index) => ({
    ...option,
    value: countShare(options[index].count, option.share, unit),
  }));
}

/** Все ответы одной строкой — её читает экранный диктор вместо полос. */
function spoken(rows: readonly DistributionRow[]): string {
  return rows.map(row => `${row.correct ? "✓ " : ""}${row.label} — ${row.value}`).join(" · ");
}

function spreadModel(source: CompactSource, spread: SpreadView): CompactModel {
  let options: Counted[] = spread.options.map(o => ({ ...o }));
  // У короткого ответа написаний бывают десятки: пять частых поимённо, остальное — одной суммой.
  if (source.questionType === "short" && options.length > WRITTEN_VISIBLE + 1) {
    const ranked = [...options].sort((a, b) => b.share - a.share);
    const shown = new Set(ranked.slice(0, WRITTEN_VISIBLE));
    const hidden = options.filter(o => !shown.has(o));
    options = [
      ...options.filter(o => shown.has(o)),
      {
        label: `ещё ${hidden.length} ${pluralize(hidden.length, "написание", "написания", "написаний")}`,
        count: hidden.reduce((sum, o) => sum + o.count, 0),
        share: hidden.reduce((sum, o) => sum + o.share, 0),
        rest: true,
      },
    ];
  }
  const colored = withValue(options, source.questionType === "allocation" ? "б." : undefined);
  // Сумма остальных написаний — последней, какой бы большой она ни была: это не ответ.
  const rows = [...colored].sort((a, b) => Number(!!a.rest) - Number(!!b.rest) || b.share - a.share);
  return { kind: "bar", options: colored, summary: spoken(rows), rows };
}

/**
 * «Сценарий в ИС» (Э5б, эскиз sim-scenario-analytics.html): исходы прогонов. Цвет — по смыслу
 * исхода, а не по палитре; полосы — все исходы в их порядке.
 */
const OUTCOME_COLOR: Record<string, string> = {
  success: CORRECT,
  partial: "var(--ou-warning-default)",
  fail: "var(--ou-error-default)",
  exited: "var(--ou-cat-digital)",
  timeout: "var(--ou-cat-bti)",
};

function simulationModel(spread: SpreadView): CompactModel {
  const rows: DistributionRow[] = spread.options.map(o => ({
    label: o.label,
    share: o.share,
    color: OUTCOME_COLOR[o.key ?? ""] ?? REST,
    value: countShare(o.count, o.share),
  }));
  return { kind: "bar", options: rows, summary: spoken(rows), rows };
}

/** «655 из 964 (68 %)»: единицы складываются из разных ответов, поэтому знаменатель назван. */
function ofTotal(count: number, total: number, share: number): string {
  return countShare(count, share * 100).replace(" (", ` из ${total} (`);
}

function unitsModel(units: UnitsView): CompactModel {
  const okShare = units.share * 100;
  const labels = units.type === "matching"
    ? ["пары верно", "пары неверно"]
    : units.type === "ranking" ? ["на своём месте", "не на своём"] : ["пропуски верно", "пропуски неверно"];
  const options = colorize([
    { label: labels[0], share: okShare, correct: true },
    { label: labels[1], share: 100 - okShare, rest: true },
  ]);
  const worst = [...units.units].sort((a, b) => a.share - b.share)[0];
  const summary = [
    `${labels[0]} — ${ofTotal(units.correctUnits, units.totalUnits, units.share)}`,
    worst && units.units.length > 1
      ? `хуже всех: ${cut(worst.label)} — ${ofTotal(worst.count, units.observations, worst.share)}`
      : null,
    units.type === "ranking" && units.meanShift !== null && units.meanShift !== undefined
      ? `средний сдвиг ${num(units.meanShift, 1)} позиции`
      : null,
  ].filter(Boolean).join(" · ");
  return { kind: "bar", options, summary };
}

/**
 * Модель сжатого вида для строки таблицы.
 *
 * @param source тип вопроса и то, что о его ответах посчитал сервер
 * @returns что рисовать; `null` — рисовать нечего (сервер ничего не посчитал)
 */
export function compactModel(source: CompactSource): CompactModel | null {
  if (source.volume) {
    const v = source.volume;
    return {
      kind: "volume",
      summary: `${v.answered} ${pluralize(v.answered, "ответ", "ответа", "ответов")} · медиана ${v.medianLength} ${pluralize(v.medianLength, "знак", "знака", "знаков")} (от ${v.minLength} до ${v.maxLength}) · читать — на странице вопроса`,
    };
  }
  if (source.units) return unitsModel(source.units);
  if (source.questionType === "simulation" && source.spread && source.spread.options.length > 0) {
    return simulationModel(source.spread);
  }
  if (source.spread && source.spread.options.length > 0) return spreadModel(source, source.spread);
  return null;
}

/** Свойства сжатого вида. */
export interface CompactDistributionProps {
  model: CompactModel;
}

/**
 * Сжатый вид распределения — ячейка таблицы.
 *
 * @param props - модель из {@link compactModel}
 * @returns полосы ответов, полоса единиц с подписью либо сводка текста
 */
export function CompactDistribution({ model }: CompactDistributionProps) {
  if (model.kind === "volume") {
    return <Text variant="body-xs" tone="muted" className="ou-grid__cell-wrap">{model.summary}</Text>;
  }
  if (model.rows) {
    return (
      <Stack gap={1} role="img" aria-label={model.summary} className="tb-dist">
        {model.rows.map((row, index) => (
          <Stack key={`${row.label}-${index}`} gap={1}>
            <Stack direction="row" justify="between" gap={2} className="tb-hbar__head">
              {/* Длинная подпись обрезается многоточием; целиком она в подсказке браузера. */}
              <Text variant="body-xs" tone="muted" className="tb-hbar__label" title={row.label}>
                {`${row.correct ? "✓ " : ""}${row.label}`}
              </Text>
              <Text variant="body-xs" tone="muted" className="tb-hbar__value">{row.value}</Text>
            </Stack>
            {/* Одна полоса на ответ: доля от ста, цвет ответа. У множественного выбора доля —
                отметивших этот вариант, и полосы честно складываются больше чем в сто. */}
            <ProgressStacked size="s" max={100} segments={[{ value: Math.min(100, row.share), color: row.color }]} />
          </Stack>
        ))}
      </Stack>
    );
  }
  return (
    <Stack gap={1} className="tb-dist">
      <ProgressStacked
        size="s"
        role="img"
        aria-label={model.summary}
        max={100}
        segments={model.options.map(option => ({ value: option.share, color: option.color }))}
      />
      <Text variant="body-xs" tone="muted" className="ou-grid__cell-wrap">{model.summary}</Text>
    </Stack>
  );
}
