/**
 * @module features/tests/editor/sections/sim-axes
 * @description «Сценарий в ИС», шаг П4 «Оценка по осям»: поля модели оценки в ящике теста — согласованный эскиз
 * `docs/wireframes/sim-scenario-test-editor.html` (состояния 4.1 `sim-e5-answer`, 4.2 `sim-e5-qscoring`, 4.4
 * `sim-axes-test`, 4.5 `sim-axes-qscoring`, 4.6 `sim-axes-qscoring-own`, 4.7 `sim-axes-noroutes`).
 *
 * Два уровня цепочки (план П4-2): блок «Оценка сценариев по умолчанию» вкладки «Оценка ответа» (модель, оси, порог
 * теста) и окно «Оценка вопроса в тесте» (то же с выбором «Как в тесте» и порогом сценария уровнем выше). Порог
 * хранится долей (0,7), показывается процентами (70). В окне вопроса — таблица «Засчитывается, если путь не дороже»
 * по маршрутам каждого устройства (П4-16, расхождение Р-7): числа маршрутов считает рабочий поток редактора сценария.
 */
import { Banner, Input, SegmentedControl, Switch, Tag, Text } from "@skillum/ui-kit";
import type { Route, Scenario } from "@shared/sim/contract";
import { stepLimit, steps, stepWord } from "@shared/sim/grade-view";
import type { SimAxesSwitches, SimPenalties, SimScoringModel } from "@shared/sim/scoring";
import type { SimScoringSettings } from "@shared/schema";
import { useOptimum } from "@/features/sim-editor/routes/use-optimum";
import { shareToPercent } from "./sim-penalties";

/** Штрафы, которые в модели по осям снижают ось «Точность» (решение 57): без промаха и схода. */
export const SIM_ACCURACY_KEYS: ReadonlyArray<keyof SimPenalties> = ["blocked", "wrongValue", "trap", "hint"];

/** Пояснения моделей под выбором модели теста. */
export const SIM_MODEL_DESC: Record<SimScoringModel, string> = {
  axes: "Балл — произведение осей: результат × эффективность пути × точность × время. Каждая ось от 0 до 100 %, выключенная ось равна 100 %.",
  penalties: "Балл — доля выполненной цели минус штрафы за каждый случай, не ниже нуля.",
};

/** Что значит модель теста — подсказка «Как в тесте» окна вопроса. */
const SIM_MODEL_INHERITED: Record<SimScoringModel, string> = {
  axes: "В тесте — по осям: результат × эффективность пути × точность × время.",
  penalties: "В тесте — штрафами: доля выполненной цели минус штрафы за каждый случай.",
};

/** Подпись под таблицей штрафов точности. */
export const SIM_ACCURACY_NOTE = "Промахи и сход с маршрута в этой модели не штрафуются: они удлиняют путь и снижают эффективность.";

const EFFICIENCY_HINT = "Насколько путь участника длиннее пути по маршруту сценария. У сценария без маршрутов не оценивается";
const TIME_HINT = "Дольше нормы времени сценария — ниже балл. У сценария без нормы не оценивается";
const THRESHOLD_RULE = "Прогон с эффективностью ниже порога не засчитывается.";

/**
 * Проценты порога из поля → доля; пусто — `null` (уровнем выше); неверное — `undefined`. Порог больше нуля и не
 * больше 100 %: нулевой порог ничего не отсекает, его задают пустым полем.
 *
 * @param raw - Текст поля.
 * @returns Доля, `null` или `undefined`.
 */
export function thresholdToShare(raw: string): number | null | undefined {
  const text = raw.trim().replace(",", ".");
  if (text === "") return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n <= 0 || n > 100) return undefined;
  return Math.round(n * 100) / 10000;
}

/** Доля → «70 %» для подсказок. */
function percentText(share: number): string {
  return `${shareToPercent(share).replace(".", ",")}\u00a0%`;
}

/** Секунды → «2:30». */
export function clockText(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Оценка маршрута: «1», «0,9». */
function ratingText(rating: number): string {
  return String(Math.round(rating * 100) / 100).replace(".", ",");
}

// ─── Уровень теста ──────────────────────────────────────────────────────────

/** «Модель оценки» теста: «По осям» / «Штрафами» с пояснением выбранной. */
export function SimModelSwitch({
  value,
  onChange,
  disabled,
}: {
  value: SimScoringModel;
  onChange: (next: SimScoringModel) => void;
  disabled?: boolean;
}) {
  return (
    <div className="ou-formfield">
      <label className="ou-formfield__lbl" id="sim-model-lbl">Модель оценки</label>
      <SegmentedControl<SimScoringModel>
        size="s"
        value={value}
        aria-labelledby="sim-model-lbl"
        items={[
          { value: "axes", label: "По осям", disabled },
          { value: "penalties", label: "Штрафами", disabled },
        ]}
        onChange={onChange}
        data-testid="sim-model-switch"
      />
      <div className="ou-formfield__desc">{SIM_MODEL_DESC[value]}</div>
    </div>
  );
}

/** Пояснения «Прогон сценария» уровня теста (эскизы 4.4 и 4.11). */
const SIM_GRADED_DESC = {
  graded: "Прогон входит в балл и вердикт теста по модели ниже. Сценарий без цели тест только наблюдает.",
  simulation: "Прогон не входит в балл и вердикт теста: проверки цели не запускаются, прогон кончается финалом, кнопкой «Я закончил», выходом или по времени. Модель, оси, порог и штрафы ниже действуют у сценариев, которым оценка возвращена в их окне «Оценка вопроса в тесте».",
} as const;

/**
 * Шаг П4б (П4б-12; эскизы 4.4 и 4.11): «Прогон сценария» теста — оценивать сценарии или использовать их как
 * симуляцию. Первым в блоке «Оценка сценариев по умолчанию»: модель, оси, порог и штрафы под ним остаются
 * видимыми — вопрос может вернуть себе «Оценивать» и унаследует их.
 */
export function SimGradedSwitch({
  value,
  onChange,
  disabled,
}: {
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="ou-formfield">
      <label className="ou-formfield__lbl" id="sim-graded-lbl">Прогон сценария</label>
      <SegmentedControl<"graded" | "simulation">
        size="s"
        value={value ? "graded" : "simulation"}
        aria-labelledby="sim-graded-lbl"
        items={[
          { value: "graded", label: "Оценивать", disabled },
          { value: "simulation", label: "Использовать как симуляцию", disabled },
        ]}
        onChange={(next) => onChange(next === "graded")}
        data-testid="sim-graded-switch"
      />
      <div className="ou-formfield__desc">{SIM_GRADED_DESC[value ? "graded" : "simulation"]}</div>
    </div>
  );
}

/**
 * Оси и порог теста в модели по осям (эскиз 4.4): переключатели «Эффективность пути» и «Время выполнения», «Порог
 * эффективности по умолчанию». С выключенной эффективностью порог не действует (решение П4-21), поле недоступно.
 */
export function SimAxesTestSettings({
  value,
  onChange,
  disabled,
}: {
  value: SimScoringSettings | null | undefined;
  onChange: (patch: SimScoringSettings) => void;
  disabled?: boolean;
}) {
  const axes: SimAxesSwitches = { efficiency: value?.axes?.efficiency ?? true, time: value?.axes?.time ?? false };
  const setAxis = (key: keyof SimAxesSwitches, on: boolean) => onChange({ axes: { ...(value?.axes ?? {}), [key]: on } });
  const threshold = typeof value?.minEfficiency === "number" ? shareToPercent(value.minEfficiency) : "";
  const setThreshold = (raw: string) => {
    const share = thresholdToShare(raw);
    if (share === undefined) return;
    onChange({ minEfficiency: share ?? undefined });
  };
  return (
    <>
      {/* Sketch 4.4: each switch sits in its own form field, so the DS spacing between fields applies. */}
      <div className="ou-formfield">
        <Switch
          label="Эффективность пути"
          description={EFFICIENCY_HINT}
          checked={axes.efficiency}
          disabled={disabled}
          onChange={(e) => setAxis("efficiency", e.target.checked)}
          data-testid="sim-axis-efficiency"
        />
      </div>
      <div className="ou-formfield">
        <Switch
          label="Время выполнения"
          description={TIME_HINT}
          checked={axes.time}
          disabled={disabled}
          onChange={(e) => setAxis("time", e.target.checked)}
          data-testid="sim-axis-time"
        />
      </div>
      <Input
        size="m"
        className="tb-qscoring__pct"
        label="Порог эффективности по умолчанию"
        inputMode="decimal"
        value={axes.efficiency ? threshold : ""}
        placeholder="нет"
        suffix="%"
        disabled={disabled || !axes.efficiency}
        hint={
          axes.efficiency
            ? `${THRESHOLD_RULE} Действует у сценариев, где порог не задан в самом сценарии. Пусто — порога нет.`
            : "Порог не применяется: эффективность пути не учитывается."
        }
        onChange={(e) => setThreshold(e.target.value)}
        data-testid="sim-threshold-test"
      />
    </>
  );
}

/** Заголовок таблицы штрафов точности. */
export function SimAccuracyHead() {
  return (
    <div className="tb-qscoring__price">
      <span className="tb-qscoring__price-lbl">Штрафы точности</span>
      <Tag tone="neutral" variant="outline">% оси «Точность» за каждый случай</Tag>
    </div>
  );
}

// ─── Уровень вопроса ────────────────────────────────────────────────────────

type Choice = "inherit" | "on" | "off";

/**
 * Выбор из трёх «Как в тесте / да / нет» окна вопроса: переключатель не умеет сказать «как в тесте».
 *
 * @param props.value - Значение вопроса; `null`/`undefined` — уровнем выше.
 */
export function SimInheritChoice({
  id,
  label,
  value,
  onChange,
  onLabel,
  offLabel,
  desc,
  disabled,
  testId,
}: {
  id: string;
  label: string;
  value: boolean | null | undefined;
  onChange: (next: boolean | null) => void;
  onLabel: string;
  offLabel: string;
  desc: string;
  disabled?: boolean;
  testId: string;
}) {
  const current: Choice = value === true ? "on" : value === false ? "off" : "inherit";
  return (
    <div className="ou-formfield">
      <label className="ou-formfield__lbl" id={`${id}-lbl`}>{label}</label>
      <SegmentedControl<Choice>
        size="s"
        value={current}
        aria-labelledby={`${id}-lbl`}
        items={[
          { value: "inherit", label: "Как в тесте", disabled },
          { value: "on", label: onLabel, disabled },
          { value: "off", label: offLabel, disabled },
        ]}
        onChange={(next) => onChange(next === "inherit" ? null : next === "on")}
        data-testid={testId}
      />
      <div className="ou-formfield__desc">{desc}</div>
    </div>
  );
}

type ModelChoice = "inherit" | SimScoringModel;

/** «Модель оценки» вопроса: «Как в тесте» / «По осям» / «Штрафами» (П4-16, П4-17). */
export function SimModelChoice({
  value,
  inherited,
  onChange,
  disabled,
}: {
  value: SimScoringModel | null | undefined;
  inherited: SimScoringModel;
  onChange: (next: SimScoringModel | null) => void;
  disabled?: boolean;
}) {
  return (
    <div className="ou-formfield">
      <label className="ou-formfield__lbl" id="sim-qmodel-lbl">Модель оценки</label>
      <SegmentedControl<ModelChoice>
        size="s"
        value={value ?? "inherit"}
        aria-labelledby="sim-qmodel-lbl"
        items={[
          { value: "inherit", label: "Как в тесте", disabled },
          { value: "axes", label: "По осям", disabled },
          { value: "penalties", label: "Штрафами", disabled },
        ]}
        onChange={(next) => onChange(next === "inherit" ? null : next)}
        data-testid="sim-model-choice"
      />
      <div className="ou-formfield__desc">{SIM_MODEL_INHERITED[inherited]}</div>
    </div>
  );
}

/** Подсказка «Как в тесте» оси вопроса. */
export function axisInheritedText(on: boolean): string {
  return on ? "В тесте — учитывается." : "В тесте — не учитывается.";
}

/**
 * Пояснение оси времени вопроса (эскизы 4.5, 4.6): что в тесте, норма сценария и — когда ось действует — что она
 * делает с баллом.
 *
 * @param inherited - Ось времени уровнем выше.
 * @param effective - Ось времени вопроса после выбора.
 * @param normSeconds - Норма времени сценария; нет — ось не оценивается.
 */
export function timeAxisText(inherited: boolean, effective: boolean, normSeconds: number | undefined): string {
  const head = axisInheritedText(inherited);
  if (!normSeconds || normSeconds <= 0) return `${head} У сценария нет нормы времени: время не оценивается.`;
  const norm = `Норма времени в сценарии — ${clockText(normSeconds)}`;
  return effective ? `${head} ${norm}: прогон вдвое дольше нормы получает по этой оси 50\u00a0%.` : `${head} ${norm}.`;
}

/** Откуда порог уровнем выше: сценарий, тест или его нет. */
export interface InheritedThreshold {
  share: number | null;
  from: "scenario" | "test" | null;
}

/**
 * Поле «Порог эффективности» вопроса. Пусто — порог уровнем выше (сценария, иначе теста); его число стоит в поле
 * подсказкой. Без маршрутов и с выключенной эффективностью порог не применяется — поле недоступно.
 */
export function SimThresholdField({
  value,
  inherited,
  inactive,
  onChange,
  disabled,
}: {
  value: string;
  inherited: InheritedThreshold;
  /** Почему порог не применяется; `null` — применяется. */
  inactive: string | null;
  onChange: (raw: string) => void;
  disabled?: boolean;
}) {
  const source = inherited.from === "scenario" ? "порог сценария" : "порог теста";
  const hint = inactive
    ?? (inherited.share !== null ? `Пусто — ${source}: ${percentText(inherited.share)}. ${THRESHOLD_RULE}` : `Пусто — порога нет. ${THRESHOLD_RULE}`);
  return (
    <Input
      size="m"
      className="tb-qscoring__pct"
      label="Порог эффективности"
      inputMode="decimal"
      value={inactive ? "" : value}
      placeholder={inactive || inherited.share === null ? "нет" : shareToPercent(inherited.share)}
      suffix="%"
      disabled={disabled || inactive !== null}
      hint={hint}
      onChange={(e) => onChange(e.target.value)}
      data-testid="sim-threshold-question"
    />
  );
}

// ─── Порог в шагах ──────────────────────────────────────────────────────────

/** Числа маршрутов одного устройства: оптимум и стоимость каждого маршрута. */
export interface RouteNumbersView {
  best: number | null;
  /** `C(r)` по маршруту; `null` — маршрут не проходится или поиск не уложился. */
  routes: Record<string, number | null>;
}

/** Строка таблицы «Засчитывается, если путь не дороже». */
export interface RouteLimitRow {
  key: string;
  title: string;
  /** «1», «0,9»; у строки «Вне маршрутов» — «—». */
  rating: string;
  /** Стоимость; `null` — не посчитана. */
  cost: number | null;
  optimum: boolean;
  /** «12,8 шага», «не засчитывается», «—». */
  limit: string;
  /** Оценка маршрута ниже порога: прогон по нему порог не пройдёт никогда. */
  never: boolean;
}

/**
 * Таблица предела в шагах (П4-16): прогон по маршруту `r` проходит порог при `C ≤ rating(r) × C(r) / порог`; вне
 * маршрутов — от оптимума с оценкой «других путей» сценария (её нет — 1). Предел округляется вниз до десятой, как
 * в окне результата прогона.
 *
 * @param routes - Маршруты устройства.
 * @param numbers - Посчитанные числа.
 * @param threshold - Действующий порог, доля.
 * @param otherRouteRating - Оценка прогона вне маршрутов из настроек сценария.
 * @returns Строки таблицы: маршруты по порядку, затем «Вне маршрутов», если оптимум известен.
 */
export function routeLimitRows(
  routes: ReadonlyArray<Pick<Route, "id" | "title" | "rating">>,
  numbers: RouteNumbersView,
  threshold: number,
  otherRouteRating?: number,
): RouteLimitRow[] {
  let optimumMarked = false;
  const rows: RouteLimitRow[] = routes.map((r) => {
    const cost = numbers.routes[r.id] ?? null;
    const optimum = !optimumMarked && cost !== null && cost === numbers.best;
    if (optimum) optimumMarked = true;
    const never = r.rating < threshold;
    const limit = never ? "не засчитывается" : cost === null ? "—" : limitText(stepLimit(r.rating, cost, threshold));
    return { key: r.id, title: r.title, rating: ratingText(r.rating), cost, optimum, limit, never };
  });
  if (numbers.best !== null) {
    const rating = otherRouteRating ?? 1;
    const never = rating < threshold;
    rows.push({
      key: "",
      title: "Вне маршрутов",
      rating: "—",
      cost: numbers.best,
      optimum: false,
      limit: never ? "не засчитывается" : limitText(stepLimit(rating, numbers.best, threshold)),
      never: false,
    });
  }
  return rows;
}

function limitText(n: number): string {
  return `${steps(n)} ${stepWord(n)}`;
}

/** Таблица одного устройства; числа считает рабочий поток, пока они нужны. */
function DeviceRouteLimits({ scenario, device, threshold }: { scenario: Scenario; device: string; threshold: number }) {
  const variant = scenario.variants.find((v) => v.id === device);
  const state = useOptimum(scenario, device, true);
  if (!variant) return null;
  const routes = variant.routes ?? [];
  const caption = `Маршрут · ${variant.title}`;
  if (state.status !== "done") {
    return (
      <Text as="p" variant="body-s" tone="muted" data-testid={`sim-limits-${device}-wait`}>
        {state.status === "error" ? `${caption}: числа не посчитаны — ${state.reason}.` : `${caption}: считается…`}
      </Text>
    );
  }
  const numbers: RouteNumbersView = {
    best: state.result.best?.cost ?? null,
    routes: Object.fromEntries(state.result.routes.map((r) => [r.route, r.status === "found" && typeof r.cost === "number" ? r.cost : null])),
  };
  const rows = routeLimitRows(routes, numbers, threshold, scenario.settings?.otherRouteRating);
  return (
    <>
      {rows.filter((r) => r.never).map((r) => (
        <Banner
          key={`never-${r.key}`}
          tone="warning"
          title={`Маршрут «${r.title}» не засчитывается никогда`}
          description={`Его оценка ${r.rating} ниже порога ${percentText(threshold)}: прогон по этому маршруту не пройдёт порог даже без лишних шагов. Снизьте порог или поднимите оценку маршрута в редакторе сценария.`}
          data-testid={`sim-limits-never-${r.key}`}
        />
      ))}
      <table className="tb-table tb-qscoring__limits" aria-label={`Порог в шагах, ${variant.title}`} data-testid={`sim-limits-${device}`}>
        <thead>
          <tr>
            <th>{caption}</th>
            <th className="tb-num">Оценка</th>
            <th className="tb-num">Стоимость</th>
            <th className="tb-num">Засчитывается, если путь не дороже</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key || "other"}>
              <td>{r.title}</td>
              <td className="tb-num">{r.rating}</td>
              <td className="tb-num">
                {r.cost === null ? "—" : steps(r.cost)}
                {r.optimum && <> <Tag tone="neutral" variant="outline">оптимум</Tag></>}
              </td>
              <td className="tb-num">{r.limit}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/**
 * Предел в шагах по маршрутам каждого устройства, у которого маршруты есть (эскизы 4.5, 4.6).
 *
 * @param props.scenario - Сценарий вопроса.
 * @param props.threshold - Действующий порог, доля.
 */
export function SimRouteLimits({ scenario, threshold }: { scenario: Scenario; threshold: number }) {
  const devices = scenario.variants.filter((v) => (v.routes ?? []).length > 0);
  if (devices.length === 0) return null;
  return (
    <>
      {devices.map((v) => <DeviceRouteLimits key={v.id} scenario={scenario} device={v.id} threshold={threshold} />)}
      <Text as="p" variant="body-s" tone="muted">
        Оптимум и стоимость маршрутов посчитаны по сценарию; «вне маршрутов» — прогон, не совпавший ни с одним маршрутом,
        его эффективность считается от оптимума.
      </Text>
    </>
  );
}
