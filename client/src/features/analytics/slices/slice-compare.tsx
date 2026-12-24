/**
 * @module features/analytics/slices/slice-compare
 * @description PRD-56 FR-07, FR-07a, FR-07f, FR-07g: comparison of slices, «Результат и темы»
 * (wireframe approved/analytics-slices-compare.html).
 *
 * The choice of slices stands in the first card; below it four cards answer in turn: how many people
 * passed, how the results are spread, what the numbers are and how far the slices are from each
 * other. The compared slices are named everywhere and carry the same colour in every card: there is
 * no invisible «base» everything is measured against.
 *
 * The numbers come from `GET /api/analytics/slices/compare`; only the differences are taken here,
 * because the measure and the units are chosen on the screen.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { Button, Card, CardBody, EmptyState, Text } from "@skillum/ui-kit";
import type { AttemptPick } from "@shared/analytics/attempt-pick";

import { conditionsToFilter, describeConditions } from "../registry/filter-state";
import { useRegistryDictionaries } from "../registry/use-dictionaries";

import { CompareFrame } from "./compare-frame";
import { CompareMatrix } from "./compare-matrix";
import { CompareSpread } from "./compare-spread";
import { CompareSummary } from "./compare-summary";
import { CompareTotals } from "./compare-totals";
import type { ComparisonView, Unit } from "./comparison";
import type { SliceTones } from "./comparison-names";
import type { SliceRow } from "./slice-list";
import { SliceSlots } from "./slice-slots";

/** Свойства сравнения. */
export interface SliceCompareProps {
  /** Тест — общее условие сравнения (FR-07e): он один для всех сравниваемых срезов. */
  testId: string;
  from?: string;
  to?: string;
  /** Common attempt rule of the compared slices (FR-07u). */
  attempts: AttemptPick;
  /**
   * Отбор, набранный в реестре, — сравнивается НАРАВНЕ с сохранёнными срезами и сохранения
   * не требует (FR-07b). Без этого «сравни то, что я отобрал, с Розницей» стоило бы похода в
   * реестр, придумывания имени и лишней строки в списке срезов, нужной на одну минуту.
   */
  adhoc?: Record<string, unknown> | null;
  /**
   * Имя временного среза. Срез, отправленный в сравнение из строки списка («Розница»), —
   * не «Текущий отбор»: безымянная колонка заставила бы гадать, какую строку сюда принесли.
   */
  adhocName?: string | null;
  /**
   * Э3.2: выбранные срезы — снаружи, общие с другими видами сравнения вкладки «Срезы»: смена
   * вида не должна сбрасывать выбор.
   */
  slots: Array<string | null>;
  onSlotsChange: (slots: Array<string | null>) => void;
  /** Цвета выбранных срезов — живут вместе с выбором. */
  tones: SliceTones;
  /** Шапка карточки выбора срезов. */
  heading: ReactNode;
  /** Переключатель видов сравнения — между выбором срезов и результатом. */
  between?: ReactNode;
  /** У теста нет общего балла: условие «только лучшая попытка» недоступно. */
  measurement?: boolean;
  /** Опросник: оценивания в тесте нет, и сравнивать здесь нечего. */
  notGraded?: boolean;
  /** Открыть вкладку «Выдача» — там уровни адаптивного теста. */
  onOpenDelivery: () => void;
}

/** Карточка со словами вместо сравнения. */
function Message({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
  return (
    <Card>
      <CardBody>
        <EmptyState layout="inline" title={title} description={description} actions={actions} />
      </CardBody>
    </Card>
  );
}

/**
 * Сравнение срезов «Результат и темы».
 *
 * @param props - тест, период, выбранные срезы и их цвета
 * @returns карточка выбора и карточки сравнения либо объяснение, почему их нет
 */
export function SliceCompare({
  testId, from, to, attempts, adhoc, adhocName, slots, onSlotsChange, tones, heading, between,
  measurement, notGraded = false, onOpenDelivery,
}: SliceCompareProps) {
  const [available, setAvailable] = useState<SliceRow[] | null>(null);
  const [comparison, setComparison] = useState<ComparisonView | null>(null);
  const [failed, setFailed] = useState<"list" | "comparison" | null>(null);
  /** Счётчик перезагрузок: правка условий меняет числа, и список надо пересчитать. */
  const [reloads, setReloads] = useState(0);
  /** Темы с раскрытыми подтемами — общие у графика и сводки. */
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  /** Единицы сводки и матриц. */
  const [unit, setUnit] = useState<Unit>("percent");
  /** Названия тестов и групп — чтобы условие читалось, а не значилось кодом. */
  const dictionaries = useRegistryDictionaries();

  /** Рамка и временный срез — одни и те же у списка и у сравнения. */
  const frame = useMemo(() => {
    const query = new URLSearchParams({ testId });
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    query.set("attempts", attempts);
    // Набранный отбор считается сервером тем же кодом, что сохранённый срез: двух расчётов
    // одной величины в продукте быть не должно (FR-25).
    if (adhoc && Object.keys(adhoc).length > 0) {
      query.set("conditions", JSON.stringify(adhoc));
      if (adhocName?.trim()) query.set("conditionsName", adhocName.trim());
    }
    return query.toString();
  }, [testId, from, to, attempts, adhoc, adhocName]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await fetch(`/api/analytics/slices?${frame}&withWhole=1`, { credentials: "include" });
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json() as { slices: SliceRow[] };
        if (alive) setAvailable(data.slices ?? []);
      } catch {
        if (alive) setFailed("list");
      }
    })();
    return () => { alive = false; };
  }, [frame, reloads]);

  const selected = useMemo(
    () => slots.filter((id): id is string => id !== null && !!available?.some(slice => slice.id === id)),
    [slots, available],
  );
  const asked = !notGraded && selected.length >= 2
    ? selected.map(id => `&sliceId=${encodeURIComponent(id)}`).join("")
    : "";

  useEffect(() => {
    if (!asked) return undefined;
    let alive = true;
    void (async () => {
      try {
        const response = await fetch(`/api/analytics/slices/compare?${frame}${asked}`, { credentials: "include" });
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json() as ComparisonView;
        if (!alive) return;
        setComparison(data);
        setFailed(null);
      } catch {
        if (alive) setFailed("comparison");
      }
    })();
    return () => { alive = false; };
  }, [frame, asked, reloads]);

  const conditionsOf = useMemo(
    () => new Map((available ?? []).map(slice => [
      slice.id,
      // Тест в подписи не называется: он задан страницей, у всех срезов сравнения один.
      describeConditions({ ...conditionsToFilter(slice.conditions), testIds: [] }, dictionaries),
    ])),
    [available, dictionaries],
  );

  /**
   * Пока новый набор считается, остаётся прежний ответ без снятых срезов: карточки не пропадают, и
   * раскрытые темы с выбранной мерой переживают смену среза.
   */
  const data = useMemo(() => {
    if (!comparison) return null;
    const slices = comparison.slices.filter(slice => selected.includes(slice.id));
    return slices.length >= 2 ? { ...comparison, slices } : null;
  }, [comparison, selected]);

  const toggle = (topicId: string) => setOpen(previous => {
    const next = new Set(previous);
    if (!next.delete(topicId)) next.add(topicId);
    return next;
  });

  /** Что стоит под карточкой выбора. */
  const body = () => {
    if (notGraded) {
      return (
        <Message
          title="В этом тесте нет оценивания"
          description="Сдавших и результатов по темам у него нет. Сравните срезы на виде «Ответы, шкалы и показатели»."
        />
      );
    }
    if (!available) return null;
    if (available.length < 2) {
      // Кроме теста целиком сравнивать нечего, и экран обязан сказать, где срезы берут.
      return (
        <Message
          title="Сохранённых срезов пока нет"
          description="Срез сохраняют из фильтра теста: отберите нужные условия и нажмите «Сохранить как срез»."
        />
      );
    }
    if (selected.length < 2) {
      return (
        <Message
          title={selected.length === 1 ? "Выберите второй срез" : "Выберите срезы, которые нужно сравнить"}
          description="Сравнение появится, когда выбраны два среза или больше."
        />
      );
    }
    if (failed === "comparison") return <Text tone="error">Не удалось сравнить срезы. Обновите страницу.</Text>;
    if (!data) return <Text tone="muted">Считаем сравнение…</Text>;
    return (
      <>
        <CompareTotals data={data} tones={tones} />
        {data.adaptive ? (
          <Message
            title="Распределения и различий здесь нет"
            description="Результат темы в адаптивном тесте — достигнутый уровень, а не доля баллов. Распределение по уровням показано на вкладке «Выдача»."
            actions={<Button variant="secondary" size="s" onClick={onOpenDelivery}>Открыть «Выдачу»</Button>}
          />
        ) : (
          <>
            <CompareSpread data={data} tones={tones} open={open} onToggle={toggle} onOpenChange={setOpen} />
            <CompareSummary
              data={data} tones={tones} open={open} onToggle={toggle} unit={unit} onUnitChange={setUnit}
            />
            <CompareMatrix data={data} tones={tones} unit={unit} />
          </>
        )}
      </>
    );
  };

  return (
    <CompareFrame
      heading={heading}
      between={between}
      failed={failed === "list"}
      slots={(
        // Слоты сравниваемых срезов: выбор, условия и снятие (FR-07f, FR-07g).
        <SliceSlots
          slots={slots}
          onSlotsChange={onSlotsChange}
          available={available ?? []}
          conditionsOf={conditionsOf}
          countLabel={slice => `${slice.completed} завершённых`}
          onConditionsSaved={() => setReloads(value => value + 1)}
          measurement={measurement}
          attempts={attempts}
          minSlots={2}
          tones={tones}
        />
      )}
    >
      {body()}
    </CompareFrame>
  );
}
