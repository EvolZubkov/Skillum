/**
 * @module features/analytics/slices/test-slices-tab
 * @description Э3.2: вкладка «Срезы» уровня теста — сохранённые срезы этого теста и их сравнение
 * (решения владельца 2026-10-03, эскиз approved/e3-test-and-question.html, состояния test-slices,
 * test-compare-result, test-compare-quality).
 *
 * Тест задан страницей, поэтому рамка расчёта списка — только период: пустой означает «за всё время»
 * и сказан словами (PRD-56 FR-07j). У сравнения рядом с периодом стоит поле «Попытки» — одно правило
 * на все сравниваемые срезы и на все виды сравнения: выборки, собранные по разным правилам, сравнивать
 * нельзя (PRD-56 FR-07u, эскиз approved/analytics-slices-compare-attempts.html). Срезы создаются из
 * фильтра уровня теста («Сохранить как срез»), здесь их смотрят и сравнивают.
 *
 * Сравнение одно на два вопроса: «Результат и темы» (расчёт PRD-56) и «Качество вопросов»
 * (расчёт PRD-66). Выбор срезов общий — смена метрик его не сбрасывает. У «Результата и
 * тем» сравнение стоит отдельными карточками под выбором (эскиз approved/analytics-slices-compare.html).
 * Отбор, присланный кнопкой «Сравнить со срезом», занимает первый слот, и все метрики считают его
 * одинаково — переключение метрик его не теряет.
 *
 * PRD-56 FR-07k, FR-21g (эскизы approved/slice-compare-answers.html, approved/analytics-indicators.html):
 * третьи метрики сравнения — «Ответы, шкалы и показатели»
 * ({@link module:features/analytics/test/answers-compare-panel}). Переключатель метрик стоит отдельной
 * строкой между выбором срезов и результатом ({@link module:features/analytics/slices/compare-frame});
 * у теста без эталона сравнение открывается на них — две другие у него пусты.
 *
 * Вид вкладки — список, «Результаты по группам»
 * ({@link module:features/analytics/slices/results-by-axis}) или сравнение — держится в адресе
 * (`?view=`), и ссылку на него можно переслать. Разбивка по группам — не срез: она режет выборку
 * страницы, поэтому над ней стоит фильтр теста, а не поля периода (решение владельца 2026-12-11,
 * эскиз approved/analytics-overview.html, состояния groups и list).
 */
import { useEffect, useState, type ReactNode } from "react";

import {
  Card,
  CardBody,
  CardHeader,
  DatePicker,
  SegmentedControl,
  Select,
  Stack,
  type DatePickerValue,
} from "@skillum/ui-kit";

import {
  ATTEMPT_PICK_OPTION_LABEL,
  ATTEMPT_PICKS,
  DEFAULT_ATTEMPT_PICK,
  attemptPickOf,
  type AttemptPick,
} from "@shared/analytics/attempt-pick";

import { pluralize } from "@/lib/i18n";
import { useAnalyticsTab } from "../levels/use-analytics-tab";
import { PsychometricsCompareBody } from "../test/psychometrics-compare-panel";
import { AnswersCompareBody } from "../test/answers-compare-panel";
import { ResultsByAxis } from "./results-by-axis";
import { SliceCompare } from "./slice-compare";
import { SliceList } from "./slice-list";
import { useSliceTones } from "./use-slice-tones";

/** Параметр адреса с видом вкладки. */
export const SLICES_VIEW_PARAM = "view";

/** Виды вкладки; первый открывается по умолчанию. */
const VIEWS = ["list", "groups", "compare"] as const;

/** Свойства вкладки. */
export interface TestSlicesTabProps {
  testId: string;
  /**
   * Отбор, присланный кнопкой «Сравнить со срезом» фильтра теста: занимает первый слот
   * сравнения. Само сравнение открывает адрес (`?view=compare`). Сохранения не требует
   * (PRD-56 FR-07b).
   */
  adhoc?: Record<string, unknown> | null;
  /**
   * Тест без эталона (измерительный): сравнение открывается на «Ответах и шкалах» — сдавших и
   * доли верных у него нет, и две другие метрики пусты (FR-07k).
   */
  measurement?: boolean;
  /**
   * У теста нет общего балла, и лучшую попытку выбрать не по чему: так у измерительного и у
   * адаптивного теста.
   */
  bestAttemptUnavailable?: boolean;
  /** Фильтр уровня теста — над видом «Результаты по группам». */
  filterBar: ReactNode;
  /** Условия этого фильтра: выборка, которую режет разбивка по группам. */
  conditions: Record<string, unknown>;
  /** Завершённых прохождений в этой выборке. */
  completed: number;
  /** Открыть вкладку «Прохождения» этого теста с условиями среза. */
  onOpenPassages: (conditions: Record<string, unknown>) => void;
  /** Открыть вкладку «Выдача»: уровни адаптивного теста — там. */
  onOpenDelivery: () => void;
}

/** Метрики сравнения (FR-07k). */
type Metric = "result" | "quality" | "answers";

/** Дата календаря в виде `ГГГГ-ММ-ДД` — так её понимают и ручка, и адрес страницы. */
function isoOf(value: DatePickerValue): string | undefined {
  if (!value || Array.isArray(value)) return undefined;
  const month = String(value.m + 1).padStart(2, "0");
  const day = String(value.d).padStart(2, "0");
  return `${value.y}-${month}-${day}`;
}

/**
 * Вкладка «Срезы» теста.
 *
 * @param props - тест, его фильтр, присланный отбор и переход к прохождениям среза
 * @returns рамка отбора и карточка «Сохранённые срезы» / «Результаты по …» / «Сравнение срезов»
 */
export function TestSlicesTab({
  testId, adhoc = null, measurement = false, bestAttemptUnavailable = measurement,
  filterBar, conditions, completed, onOpenPassages, onOpenDelivery,
}: TestSlicesTabProps) {
  /** Вид, с которого открывается сравнение. */
  const firstMetric: Metric = measurement ? "answers" : "result";
  /** Сколько сохранённых срезов у теста — приходит из списка. */
  const [savedCount, setSavedCount] = useState<number | undefined>(undefined);
  const [from, setFrom] = useState<DatePickerValue>(null);
  const [to, setTo] = useState<DatePickerValue>(null);
  const [mode, setMode] = useAnalyticsTab(VIEWS, "list", SLICES_VIEW_PARAM);
  const [metric, setMetric] = useState<Metric>(firstMetric);
  /** Правило «Попытки» — одно на все сравниваемые срезы (FR-07u); начинает с правила присланного отбора. */
  const [attempts, setAttempts] = useState<AttemptPick>(() => attemptPickOf(adhoc));
  /** The best attempt needs a total score: without it the rule of the selection cannot act. */
  const commonAttempts = attempts === "best" && bestAttemptUnavailable ? DEFAULT_ATTEMPT_PICK : attempts;
  /** Выбор срезов — общий для обеих метрик. */
  const [slots, setSlots] = useState<Array<string | null>>([adhoc ? "adhoc" : "whole", null]);
  const tones = useSliceTones(slots);
  /** Срез из строки списка, отправленный в сравнение пунктом «Сравнить с другим срезом». */
  const [compareSlice, setCompareSlice] = useState<{ conditions: Record<string, unknown>; name: string } | null>(null);

  // Присланный отбор занимает первый слот: за этим сюда и пришли.
  useEffect(() => {
    if (adhoc) {
      setMetric(firstMetric);
      setSlots(["adhoc", null]);
      setAttempts(attemptPickOf(adhoc));
    }
  }, [adhoc, firstMetric]);

  const fromIso = isoOf(from);
  const toIso = isoOf(to);

  // Отдельной строкой между выбором срезов и результатом, у правого края (решение владельца
  // 2026-12-11): переключатель меняет то, что ниже, а выбор срезов у видов общий.
  const metricSwitch = (
    <Stack direction="row" justify="end">
      <SegmentedControl
        size="s"
        aria-label="Что сравнивать"
        value={metric}
        onChange={value => setMetric(value as Metric)}
        items={[
          { value: "result", label: "Результат и темы" },
          { value: "quality", label: "Качество вопросов" },
          { value: "answers", label: "Ответы, шкалы и показатели" },
        ]}
      />
    </Stack>
  );

  const viewSwitch = (
    <SegmentedControl
      size="s"
      aria-label="Вид вкладки"
      value={mode}
      onChange={value => setMode(String(value))}
      items={[
        { value: "list", label: "Список срезов" },
        { value: "groups", label: "Результаты по группам" },
        { value: "compare", label: "Сравнение" },
      ]}
    />
  );

  /** Поставить срез или строку разбивки в первый слот и открыть сравнение. */
  const compareWith = (sliceConditions: Record<string, unknown>, name: string) => {
    setCompareSlice({ conditions: sliceConditions, name });
    setSlots(["adhoc", null]);
    setAttempts(attemptPickOf(sliceConditions));
    setMetric(firstMetric);
    setMode("compare");
  };

  if (mode === "groups") {
    return (
      <Stack gap={4}>
        {filterBar}
        <ResultsByAxis
          testId={testId}
          conditions={conditions}
          completed={completed}
          trail={viewSwitch}
          onOpenPassages={onOpenPassages}
          onCompare={compareWith}
        />
      </Stack>
    );
  }

  const heading = (
    <CardHeader
      title={mode === "compare" ? "Сравнение срезов" : "Сохранённые срезы"}
      subtitle={mode === "compare"
        ? "Срезы этого теста в одной рамке · от двух до четырёх"
        : savedCount === undefined
          ? "Срезы этого теста · считаются заново при каждом открытии"
          : `${savedCount} ${pluralize(savedCount, "срез", "среза", "срезов")} этого теста · считаются заново при каждом открытии`}
      trail={viewSwitch}
    />
  );

  /** Общее у всех видов сравнения: рамка, присланный отбор и выбор срезов. */
  const selection = {
    testId,
    measurement: bestAttemptUnavailable,
    from: fromIso,
    to: toIso,
    attempts: commonAttempts,
    adhoc: compareSlice?.conditions ?? adhoc,
    adhocName: compareSlice?.name ?? null,
    slots,
    onSlotsChange: setSlots,
    heading,
    between: metricSwitch,
  };

  return (
    <Stack gap={4}>
      {/* Рамка расчёта: тест задан страницей, остаётся период, а у сравнения — и правило попыток. */}
      <Stack gap={4} direction="row" wrap align="end">
        <DatePicker label="Период с" value={from} onChange={setFrom} placeholder="не ограничен" />
        <DatePicker label="по" value={to} onChange={setTo} placeholder="не ограничен" />
        {mode === "compare" && (
          <Select
            label="Попытки"
            value={commonAttempts}
            onChange={setAttempts}
            options={ATTEMPT_PICKS.map(pick => {
              const unavailable = pick === "best" && bestAttemptUnavailable;
              return {
                value: pick,
                label: `${ATTEMPT_PICK_OPTION_LABEL[pick]}${unavailable ? " — у теста нет общего балла" : ""}`,
                disabled: unavailable,
              };
            })}
          />
        )}
      </Stack>

      {mode === "list" ? (
        <Card>
          {heading}
          <CardBody>
            <SliceList
              fill
              testId={testId}
              measurement={bestAttemptUnavailable}
              from={fromIso}
              to={toIso}
              onLoaded={setSavedCount}
              // Строка среза — в «Прохождения» этого теста с условиями среза и периодом рамки.
              onOpenRegistry={sliceConditions => onOpenPassages({
                ...sliceConditions,
                ...(fromIso ? { from: fromIso } : {}),
                ...(toIso ? { to: toIso } : {}),
              })}
              onCompare={compareWith}
            />
          </CardBody>
        </Card>
      ) : metric === "result" ? (
        <SliceCompare {...selection} tones={tones} notGraded={measurement} onOpenDelivery={onOpenDelivery} />
      ) : metric === "answers" ? (
        <AnswersCompareBody {...selection} />
      ) : (
        <PsychometricsCompareBody {...selection} />
      )}
    </Stack>
  );
}
