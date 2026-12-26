/**
 * @module server/services/analytics/simulation-stats
 * @description «Сценарий в ИС», этап Э5б: аналитика вопроса-сценария — согласованный эскиз
 * `docs/wireframes/sim-scenario-analytics.html`.
 *
 * Прогон приходит в факты ответов тремя видами, и все три читает {@link readSimRun}:
 *   - полный результат плеера с протоколом — веб (переигранный сервером) и телеметрия пакета;
 *   - компактный прогон без протокола — исход, доля цели, счётчики;
 *   - строка шагов взаимодействия `performance` из выгрузки отчёта LMS
 *     (`outcome[.]success[,]goal[.]100[,]misses[.]1…`).
 *
 * Исходы, доля цены, время и счётчики считаются по всем прогонам. Сцены, ошибки и карта промахов
 * — только по прогонам с протоколом: у выгрузки LMS его нет, и подпись блока называет, сколько
 * прогонов легло в основу.
 *
 * Неверные строки консоли (этап К1, решения 133 и 136) сводятся в «Типичных ошибках» по консоли и нормализованной
 * строке: её заново даёт разбор строки протокола против словаря консоли, в протоколе её нет. Раскрытие ряда —
 * строки, как их набрали, с числом участников. Ответы на скрытые запросы не показываются: в протоколе их нет, а
 * ответы на запросы вообще не ошибки строки.
 *
 * Шаг П6 (PLAN_sim_trace_analytics.md, задача 2): разрез по устройству (П6-4) — прогоны другого устройства в расчёт не
 * входят, сцены и карта — того устройства; медианы эффективности и потерянности (П6-3) — `analyzeRun` по прогонам с
 * протоколом с оптимумом, запечённым сервером, и порогом, разрешённым тестом; «До первого действия» по сценам
 * (П6-18); «Отвлечения и вставки» (П6-17) — по признакам следа, которые маршрут кладёт в факт.
 *
 * Модуль чистый: на входе сценарий и факты, на выходе вид для страницы.
 */
import type { FieldDef, Outcome, Scene, SimEvent, SimResult } from "@shared/sim/contract";
import type { ScenarioInput } from "@shared/sim/upgrade";
import { playable, type PlayableScenario } from "@shared/sim/variant";
import { replayRun } from "@shared/sim/replay";
import { fieldValueWords, screensWords } from "@shared/sim/protocol-rows";
import { clampScroll, elementTitle, frameLength, isScrolling, maxScroll, panoramaOf, seenTiles } from "@shared/sim/scroll";
import { actionLabel, analyzeRun, firstActionDelays, mainPathScenes, optimumOfView } from "@shared/sim/analysis";
import type { BakedOptimum } from "@shared/sim/grade";
import type { SimPricing } from "@shared/sim/pricing";
import { normalizeUnparsed } from "@shared/sim/console/parse";
import type { RunSignals } from "./simulation-signals";

/** Прогон в том виде, в каком его читает аналитика. */
export interface SimRunView {
  outcome: Outcome;
  goalShare: number | null;
  counts: { misses: number; blocked: number; wrongValues: number; detours: number; traps: number; hints: number };
  durationMs: number | null;
  /** Протокол; нет — прогон из выгрузки LMS или компактный. */
  events: SimEvent[] | null;
  /** Сыгранное устройство (`variants[].id`); нет — прогон без него (выгрузка LMS, компактный, версия 1). */
  device: string | null;
}

const OUTCOMES: readonly Outcome[] = ["success", "partial", "fail", "exited", "timeout"];

/** Подписи исходов — как на странице и в таблице вопросов. */
export const OUTCOME_LABEL: Record<Outcome, string> = {
  success: "Цель достигнута",
  partial: "Частично",
  fail: "Цель не достигнута",
  exited: "Вышли досрочно",
  timeout: "Время вышло",
  // Shown as separate rows by the analytics track (П6); labelled here so the key is total.
  finale: "Финал достигнут",
  declared: "Заявили о завершении",
};

const COUNT_KEYS = ["misses", "blocked", "wrongValues", "detours", "traps", "hints"] as const;
/** Имена шагов `performance` пакета (`resultsPage.js formatResponse`) → счётчики. */
const STEP_TO_COUNT: Record<string, (typeof COUNT_KEYS)[number]> = {
  misses: "misses", blocked: "blocked", wrong: "wrongValues", detours: "detours", traps: "traps", hints: "hints",
};

function n(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function isOutcome(value: unknown): value is Outcome {
  return typeof value === "string" && Object.keys(OUTCOME_LABEL).includes(value);
}

/**
 * Прочитать прогон из ответа любого из трёх видов.
 *
 * @returns прогон либо `null`, когда ответ — не прогон (пустой ответ, чужая форма)
 */
export function readSimRun(answer: unknown): SimRunView | null {
  if (typeof answer === "string") return readPerformance(answer);
  if (!answer || typeof answer !== "object") return null;
  const raw = answer as { outcome?: unknown; goal?: { share?: unknown } | null; counts?: Record<string, unknown>; durationMs?: unknown; events?: unknown };
  if (!isOutcome(raw.outcome)) return null;
  const counts = raw.counts ?? {};
  return {
    outcome: raw.outcome,
    goalShare: typeof raw.goal?.share === "number" ? raw.goal.share : null,
    counts: {
      misses: n(counts.misses), blocked: n(counts.blocked), wrongValues: n(counts.wrongValues),
      detours: n(counts.detours), traps: n(counts.traps), hints: n(counts.hints),
    },
    durationMs: typeof raw.durationMs === "number" && raw.durationMs > 0 ? raw.durationMs : null,
    events: Array.isArray(raw.events) ? (raw.events as SimEvent[]) : null,
    device: typeof (raw as { device?: unknown }).device === "string" ? (raw as { device: string }).device : null,
  };
}

/** Шаги взаимодействия `performance`: «имя[.]значение» через `[,]`. */
function readPerformance(text: string): SimRunView | null {
  const steps = new Map<string, string>();
  for (const part of text.split("[,]")) {
    const [name, value] = part.split("[.]");
    if (name && value !== undefined) steps.set(name.trim(), value.trim());
  }
  const outcome = steps.get("outcome");
  if (!isOutcome(outcome)) return null;
  const counts = { misses: 0, blocked: 0, wrongValues: 0, detours: 0, traps: 0, hints: 0 };
  for (const [step, key] of Object.entries(STEP_TO_COUNT)) counts[key] = n(Number(steps.get(step)));
  const goal = Number(steps.get("goal"));
  return { outcome, goalShare: Number.isFinite(goal) ? goal / 100 : null, counts, durationMs: null, events: null, device: null };
}

/** Факт ответа в той части, что нужна аналитике сценария. */
export interface SimFact {
  answer: unknown;
  earnedPoints: number | null;
  possiblePoints: number | null;
  latencyMs: number | null;
  /**
   * Кто прошёл: по нему «участников N» у исходных строк неверной команды. Нет — каждый прогон считается
   * отдельным участником.
   */
  participant?: string | null;
  /**
   * Шаг П6 (П6-17): признаки следа прогона. `null` или нет — следа нет, и об отвлечениях прогона ничего не известно.
   */
  signals?: RunSignals | null;
}

/** Что решает вызывающий за пределами фактов (шаг П6). */
export interface SimulationStatsOptions {
  /** Устройство разреза (П6-4); нет — все устройства. */
  device?: string | null;
  /** Оптимум, запечённый сервером по содержанию вопроса (`optimum-cache`); нет — ищется здесь. */
  optimum?: BakedOptimum | null;
  /** Порог эффективности, разрешённый тестом; `null` — порога нет; нет — порог сценария. */
  threshold?: number | null;
  /** Чем тест оценивает сценарий: штрафами, по осям или никак. */
  pricing?: SimPricing | null;
}

export interface SceneRow {
  id: string;
  title: string;
  /** П6-4: устройство сцены — только в разрезе «все устройства» при нескольких устройствах. */
  device: string | null;
  onPath: boolean;
  /** Сколько прогонов с протоколом побывали на сцене. */
  reached: number;
  /** Медиана суммарного времени на сцене за прогон, мс. */
  medianMs: number | null;
  /** П6-18: медиана от первого входа на сцену до первого действия на ней, мс; прогоны без действия не входят. */
  firstActionMs: number | null;
  missesPerRun: number | null;
  /** Доля прогонов (из побывавших), где на сцене показана подсказка. */
  hintShare: number | null;
  /** «Что не так»: узкое место, бросают, частая подсказка, шаг в сторону. */
  flag: { kind: "bottleneck" | "abandon" | "hints" | "detour"; note?: string } | null;
}

export interface ErrorRow {
  kind: "trap" | "wrong" | "blocked" | "detour" | "command";
  /** У неверной команды — нормализованная строка. */
  text: string;
  where: string;
  /** Сколько прогонов с протоколом встретили ошибку хотя бы раз. */
  runs: number;
  /** Неверная команда: строки, как их набрали, с числом участников, частые сначала. */
  lines?: Array<{ line: string; participants: number }>;
}

/**
 * Одно состояние экрана для карты промахов: сцена и набор слоёв, открытых в момент промаха
 * (меню, диалог, сообщение). Участник видел ровно это — подложка рисуется из тех же слоёв.
 * У каждой сцены есть состояние «как при входе»; состояния с другими слоями — только где
 * промахивались.
 */
/**
 * Ключ состояния карты промахов: сцена, видимые слои и — шаг 10 — положения прокручиваемых элементов, ведь участник
 * видел другие строки списка.
 */
function stateKeyOf(scene: string, visible: string[], scroll: Record<string, number>): string {
  const pos = Object.entries(scroll).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([el, p]) => `${el}=${p}`);
  return `${scene}|${visible.join(",")}${pos.length ? `|${pos.join(",")}` : ""}`;
}

export interface MissMapScene {
  sceneId: string;
  /** Ключ состояния: сцена и видимые слои. */
  stateKey: string;
  title: string;
  /** Чем состояние отличается от входа в сцену: «+ «Ошибка сохранения»»; нет — вид при входе. */
  stateLabel: string | null;
  /** П6-4: устройство состояния, когда в разрезе их несколько; `null` — одно. */
  device: string | null;
  stage: { w: number; h: number };
  /**
   * Видимые слои — изображения в координатах сцены, в порядке наложения. У плитки прокручиваемого элемента
   * `crop` — сколько пикселей изображения срезает рамка с каждой стороны (шаг 10).
   */
  layers: Array<{ file: string; x: number; y: number; w: number; h: number; crop?: { top: number; right: number; bottom: number; left: number } }>;
  points: Array<[number, number]>;
  runs: number;
}

export interface SimulationStatsView {
  runs: number;
  withProtocol: number;
  outcomes: Array<{ outcome: Outcome; label: string; runs: number }>;
  meanShare: number | null;
  /** Чем тест оценивает сценарий сейчас; `null` — неизвестно. */
  pricing: SimPricing | null;
  duration: { medianMs: number; q1Ms: number; q3Ms: number; measured: number } | null;
  limitSeconds: number | null;
  misses: { perRun: number; median: number; topScene: string | null };
  hints: { runs: number; topScene: string | null };
  scenes: SceneRow[];
  errors: ErrorRow[];
  missMap: MissMapScene[];
  /** Сколько прогонов с протоколом промахнулись хотя бы раз. */
  missRuns: number;
  /** П6-4: устройства сценария для выбора; выбор показывается, когда их больше одного. */
  devices: Array<{ id: string; title: string }>;
  /** Устройство разреза; `null` — все. */
  device: string | null;
  /**
   * П6-3: эффективность — по прогонам с протоколом, дошедшим до финала, у которых она оценивается. `median` нет —
   * ни один прогон не оценён; `noOptimum` — у сценария нет ни маршрута, ни целевого финала (2.5).
   */
  efficiency: { median: number | null; runs: number; threshold: number | null; belowShare: number | null; noOptimum: boolean };
  /** П6-3: потерянность — по прогонам с протоколом, где она считается; `overShare` — доля больше 0,4. */
  lostness: { median: number | null; runs: number; overShare: number | null };
  /** Сколько прогонов выборки со следом. */
  traced: number;
  /** П6-17: отвлечения и вставки по прогонам со следом; `null` — следа нет ни у одного. */
  distractions: DistractionsView | null;
}

/** «Отвлечения и вставки» (П6-17): доли — от прогонов со следом. */
export interface DistractionsView {
  /** Уходили со вкладки: медиана времени вне вкладки у ушедших, доля прогонов дольше минуты. */
  away: { runs: number; medianMs: number | null; overMinute: number };
  /** Выходили из полного экрана: медиана времени вне его, сколько прогонов не вернулись. */
  fullscreen: { runs: number; medianMs: number | null; notReturned: number };
  /** Вставляли текст не из сценария; поля — с числом прогонов, частые сначала. */
  foreignPaste: { runs: number; fields: Array<{ title: string; runs: number }> };
  /** Копировали текст задания; поля, куда его вставляли. */
  taskCopy: { runs: number; fields: Array<{ title: string; runs: number }> };
}

/** Потерянность выше этого — «блуждали» (Smith; эскиз 1.2). */
const LOST_ABOVE = 0.4;
/** Вне вкладки дольше этого — отдельная доля в «Подробно». */
const AWAY_LONG_MS = 60_000;

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  return quantile([...values].sort((a, b) => a - b), 0.5);
}

/**
 * Неверное значение поля словами: выбор — подписью варианта, флажок — «отмечен» / «снят», текст — как набран.
 *
 * @param def поле, если известно
 * @param value значение, как его хранит протокол
 * @returns слова для «Типичных ошибок» и слоя «Ввод»
 */
export function valueText(def: FieldDef | undefined, value: string): string {
  return def === undefined || def.kind === "text" ? value.trim() : fieldValueWords(def, value);
}

/** Нормализованное значение поля — чтобы «1183» и « 1183 » были одной ошибкой. */
function normalizeValue(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

const MISS_POINTS_MAX = 2000;
const ERRORS_MAX = 12;
/** Сколько исходных строк показывает раскрытие ряда неверной команды. */
const LINES_MAX = 10;

/**
 * Аналитика вопроса-сценария по фактам его ответов.
 *
 * @param input хранимый сценарий вопроса любой версии
 * @param facts факты ответов на него в выборке страницы
 * @param options устройство разреза, запечённый оптимум и порог теста (шаг П6)
 */
export function buildSimulationStats(input: ScenarioInput, facts: readonly SimFact[], options: SimulationStatsOptions = {}): SimulationStatsView {
  const known = input.variants.map((v) => v.id);
  const device = options.device && known.includes(options.device) ? options.device : null;
  const scenario = playable(input, device ?? undefined);
  const fieldTitle = new Map((scenario.fields ?? []).map((f) => [f.id, f.title ?? f.id]));
  const fieldDefs = new Map((scenario.fields ?? []).map((f) => [f.id, f]));
  const consoleDefs = new Map(scenario.consoles.map((c) => [c.id, c]));
  /** Неверная команда → исходная строка → участники. */
  const commandLines = new Map<string, Map<string, Set<string>>>();

  /** The view of the device a run was played on; an unknown device — the view of the page. */
  const playOf = (id: string | null): PlayableScenario => {
    if (id === null) return scenario;
    try {
      return playable(input, id);
    } catch {
      return scenario;
    }
  };
  // П6-4: «все устройства» — сцены каждого устройства свои (идентификаторы уникальны по вариантам), и подписи,
  // и основной путь берутся у всех; разрез одного устройства — только у него.
  const deviceViews = (device === null ? known : [device]).map((id) => playOf(id));
  const severalDevices = deviceViews.length > 1;
  const scenes = new Map(deviceViews.flatMap((view) => view.scenes.map((sc) => [sc.id, sc] as const)));
  const sceneDevice = new Map(deviceViews.flatMap((view) => view.scenes.map((sc) => [sc.id, view.deviceId] as const)));
  const titleOf = (id: string) => scenes.get(id)?.title ?? id;
  const deviceTitleOf = (id: string): string | null => {
    if (!severalDevices) return null;
    const deviceId = sceneDevice.get(id);
    return deviceId === undefined ? null : input.variants.find((v) => v.id === deviceId)?.title ?? deviceId;
  };
  /** «Где» of a typical error: the scene, with its device when the cut has several. */
  const whereOf = (id: string) => [titleOf(id), deviceTitleOf(id)].filter(Boolean).join(" · ");

  const runs = facts
    .map((fact) => ({ fact, run: readSimRun(fact.answer) }))
    .filter((x): x is { fact: SimFact; run: SimRunView } => x.run !== null)
    // П6-4: прогон другого устройства — не в разрезе; прогон без устройства в разрез устройства не попадает.
    .filter((x) => device === null || x.run.device === device);

  const outcomeCount = new Map<Outcome, number>();
  const shares: number[] = [];
  const durations: number[] = [];
  const missCounts: number[] = [];
  let hintRuns = 0;

  // По сценам — только прогоны с протоколом.
  const reached = new Map<string, number>();
  const sceneTimes = new Map<string, number[]>();
  const sceneMisses = new Map<string, number>();
  const sceneHintRuns = new Map<string, number>();
  const exitScenes = new Map<string, number>();
  const missStates = new Map<string, { device: string; scene: string; visible: string[]; scroll: Record<string, number>; points: Array<[number, number]>; runs: number }>();
  const errorRuns = new Map<string, ErrorRow>();
  let withProtocol = 0;
  let runsWithMisses = 0;
  // П6-3: the threshold the test resolved, else the scenario's.
  const efficiencyThreshold = options.threshold !== undefined
    ? options.threshold
    : typeof scenario.settings.minEfficiency === "number" ? scenario.settings.minEfficiency : null;
  // П6-3, П6-18.
  const efficiencies: number[] = [];
  const lostnesses: number[] = [];
  const firstActions = new Map<string, number[]>();

  for (const [runIndex, { fact, run }] of runs.entries()) {
    outcomeCount.set(run.outcome, (outcomeCount.get(run.outcome) ?? 0) + 1);
    if (fact.possiblePoints && fact.possiblePoints > 0 && fact.earnedPoints !== null) shares.push(fact.earnedPoints / fact.possiblePoints);
    const duration = run.durationMs ?? fact.latencyMs;
    if (duration && duration > 0) durations.push(duration);
    missCounts.push(run.counts.misses);
    if (run.counts.hints > 0) hintRuns += 1;

    if (!run.events) continue;
    withProtocol += 1;
    // П6-3: эффективность и потерянность — у дошедших до финала. Индекс Смита мерит блуждание на пути к цели, а у
    // брошенного прогона пути к цели нет: досрочный выход давал 2,00 и смещал медиану.
    try {
      const result = { ...(fact.answer as SimResult), events: run.events };
      const analysis = analyzeRun(input, result, {
        ...(options.threshold !== undefined ? { threshold: options.threshold } : {}),
        ...(options.optimum && run.device && options.optimum[run.device] ? { optimum: options.optimum[run.device] } : {}),
      });
      const reachedFinale = result.goal?.end === "final" || result.outcome === "finale";
      if (reachedFinale && analysis.efficiency !== null) efficiencies.push(analysis.efficiency);
      if (reachedFinale && analysis.lostness !== null) lostnesses.push(analysis.lostness);
    } catch {
      // A run of a device the scenario no longer has: its metrics are not known.
    }
    for (const [scene, ms] of firstActionDelays(run.events, playOf(run.device).start)) {
      const list = firstActions.get(scene) ?? [];
      list.push(ms);
      firstActions.set(scene, list);
    }
    const seen = new Set<string>();
    const time = new Map<string, number>();
    const hinted = new Set<string>();
    const missedHere = new Set<string>();
    const errorsHere = new Set<string>();
    let current: string | null = null;
    let since = 0;
    const enter = (scene: string, t: number) => {
      if (current !== null) time.set(current, (time.get(current) ?? 0) + Math.max(0, t - since));
      current = scene;
      since = t;
      seen.add(scene);
    };
    const played = playOf(run.device);
    if (!run.events.some((e) => e.type === "enter")) enter(played.start, 0);
    const noteError = (key: string, row: Omit<ErrorRow, "runs">) => {
      if (errorsHere.has(key)) return;
      errorsHere.add(key);
      const prev = errorRuns.get(key);
      errorRuns.set(key, prev ? { ...prev, runs: prev.runs + 1 } : { ...row, runs: 1 });
    };
    for (const event of run.events) {
      if (event.type === "enter") { enter(event.scene, event.t); continue; }
      if (event.type === "miss") {
        sceneMisses.set(event.scene, (sceneMisses.get(event.scene) ?? 0) + 1);
        missedHere.add(event.scene);
        continue;
      }
      if (event.type === "hint") { hinted.add(event.scene); continue; }
      if (event.type === "action" && (event.role === "trap" || event.role === "detour")) {
        const action = actionLabel(played, event.scene, event.id);
        if (event.role === "trap") {
          noteError(`trap:${event.id}`, { kind: "trap", text: event.error ?? action?.title ?? event.id, where: whereOf(event.scene) });
        } else {
          const target = action?.goto;
          noteError(`detour:${event.id}`, { kind: "detour", text: action?.title ?? (target ? `Ушли в «${titleOf(target)}»` : event.id), where: whereOf(event.scene) });
        }
        continue;
      }
      if (event.type === "blocked") {
        const action = actionLabel(played, event.scene, event.id);
        noteError(`blocked:${event.id}`, { kind: "blocked", text: action?.title ?? event.id, where: whereOf(event.scene) });
        continue;
      }
      if (event.type === "command" && event.error !== undefined) {
        const def = consoleDefs.get(event.console);
        const normalized = def ? normalizeUnparsed(def, event.line) : event.line.trim().split(/\s+/u).join(" ");
        const key = `command:${event.console}:${normalized}`;
        noteError(key, { kind: "command", text: normalized, where: `консоль «${def?.title ?? event.console}» · ${whereOf(event.scene)}` });
        const lines = commandLines.get(key) ?? new Map<string, Set<string>>();
        const who = lines.get(event.line) ?? new Set<string>();
        who.add(fact.participant ?? `run:${runIndex}`);
        lines.set(event.line, who);
        commandLines.set(key, lines);
        continue;
      }
      if (event.type === "value" && event.correct === false) {
        const value = normalizeValue(event.value);
        noteError(`wrong:${event.field}:${value}`, {
          kind: "wrong",
          text: `«${valueText(fieldDefs.get(event.field), event.value)}»`,
          where: `поле «${fieldTitle.get(event.field) ?? event.field}» · ${whereOf(event.scene)}`,
        });
      }
    }
    // Карта промахов: что было на экране в момент промаха, знает только движок — протокол
    // хранит щелчок, а не экран. Прогон переигрывается тем же движком, что у плеера.
    const statesHere = new Set<string>();
    // The run is replayed on the device it was played on (П6-4).
    replayRun(input, { outcome: run.outcome, counts: run.counts, events: run.events, ...(run.device ? { device: run.device } : {}) }, {
      onMiss: (miss) => {
        const scroll = miss.scroll ?? {};
        // П6-4: the state of the device played — the scenes of two devices are different pictures.
        const key = `${played.deviceId}#${stateKeyOf(miss.scene, miss.visible, scroll)}`;
        const state = missStates.get(key) ?? { device: played.deviceId, scene: miss.scene, visible: miss.visible, scroll, points: [], runs: 0 };
        if (state.points.length < MISS_POINTS_MAX) state.points.push([miss.x, miss.y]);
        missStates.set(key, state);
        statesHere.add(key);
      },
    });
    for (const key of statesHere) missStates.get(key)!.runs += 1;
    const end = run.durationMs ?? run.events.reduce((max, e) => Math.max(max, e.t), 0);
    if (current !== null) time.set(current, (time.get(current) ?? 0) + Math.max(0, end - since));
    if (run.outcome === "exited" && current !== null) exitScenes.set(current, (exitScenes.get(current) ?? 0) + 1);
    for (const scene of seen) {
      reached.set(scene, (reached.get(scene) ?? 0) + 1);
      const list = sceneTimes.get(scene) ?? [];
      list.push(time.get(scene) ?? 0);
      sceneTimes.set(scene, list);
      if (hinted.has(scene)) sceneHintRuns.set(scene, (sceneHintRuns.get(scene) ?? 0) + 1);
    }
    if (missedHere.size > 0) runsWithMisses += 1;
  }

  // Порядок сцен: основной путь, затем побывавшие вне его.
  const path = deviceViews.flatMap((view) => mainPathScenes(view)).filter((id) => reached.has(id));
  const off = [...reached.keys()].filter((id) => !path.includes(id));
  const totalMisses = [...sceneMisses.values()].reduce((a, b) => a + b, 0);
  const bottleneck = [...sceneMisses.entries()].sort((a, b) => b[1] - a[1])[0];
  const abandon = [...exitScenes.entries()].sort((a, b) => b[1] - a[1])[0];

  const sceneRow = (id: string, onPath: boolean): SceneRow => {
    const r = reached.get(id) ?? 0;
    const misses = sceneMisses.get(id) ?? 0;
    const hintShare = r > 0 ? (sceneHintRuns.get(id) ?? 0) / r : null;
    let flag: SceneRow["flag"] = null;
    if (!onPath) flag = { kind: "detour" };
    else if (bottleneck && bottleneck[0] === id && totalMisses > 0 && bottleneck[1] / totalMisses >= 0.25) {
      flag = { kind: "bottleneck", note: `${Math.round((bottleneck[1] / totalMisses) * 100)}% промахов теста` };
    } else if (abandon && abandon[0] === id && withProtocol > 0 && abandon[1] / withProtocol >= 0.05) {
      flag = { kind: "abandon", note: `${Math.round((abandon[1] / withProtocol) * 100)}% вышли досрочно здесь` };
    } else if (hintShare !== null && hintShare > 0.2) flag = { kind: "hints" };
    return {
      id,
      title: titleOf(id),
      device: deviceTitleOf(id),
      onPath,
      reached: r,
      medianMs: median(sceneTimes.get(id) ?? []),
      firstActionMs: median(firstActions.get(id) ?? []),
      missesPerRun: r > 0 ? misses / r : null,
      hintShare,
      flag,
    };
  };

  // Подложка — у КАЖДОЙ сцены разбора, в его порядке: вид при входе есть всегда (рейл
  // переключает и на сцену без промахов — она показывается чистой), за ним — состояния с другими
  // открытыми слоями, где промахивались. Открывать первым — состояние с наибольшим числом
  // промахов (клиент). П6-4: устройство «все» при двух устройствах — у каждого свои сцены, своей группой рейла.
  const sceneOrder = [...path, ...off];
  const missMap: MissMapScene[] = deviceViews.flatMap((view) => {
    const viewScenes = new Map(view.scenes.map((sc) => [sc.id, sc]));
    const mediaById = new Map(view.media.map((m) => [m.id, m]));
    const deviceTitle = severalDevices ? input.variants.find((v) => v.id === view.deviceId)?.title ?? view.deviceId : null;
    const prefix = severalDevices ? `${view.deviceId}#` : "";
    /** Положения прокручиваемых элементов сцены при первом входе: `start` в пределах панорамы. */
    const initialScroll = (scene: Scene | undefined): Record<string, number> => Object.fromEntries((scene?.elements ?? []).flatMap((el) => {
      if (!isScrolling(el)) return [];
      const pano = panoramaOf(el, mediaById);
      return pano ? [[el.id, clampScroll(el.start ?? 0, maxScroll(el, pano))]] : [];
    }));
    const layerName = (scene: Scene | undefined, id: string) => {
      const el = (scene?.elements ?? []).find((e) => e.id === id);
      return el ? elementTitle(el, mediaById) : id;
    };
    const stateOf = (id: string, visible: string[], scroll: Record<string, number>, points: Array<[number, number]>, runsCount: number): MissMapScene => {
      const scene = viewScenes.get(id);
      const initial = (scene?.elements ?? []).filter((el) => !el.hidden).map((el) => el.id);
      const opened = visible.filter((v) => !initial.includes(v));
      const closed = initial.filter((v) => !visible.includes(v));
      const startAt = initialScroll(scene);
      // A scrolled list: the participant saw other rows than at entry.
      const scrolled = Object.entries(scroll).filter(([el, pos]) => pos !== (startAt[el] ?? 0)).map(([el, pos]) => {
        const def = (scene?.elements ?? []).find((e) => e.id === el);
        const len = def && isScrolling(def) ? frameLength(def) : 0;
        const name = def ? elementTitle(def, mediaById) : el;
        return len > 0 ? `«${name}» прокручен на ${screensWords(pos / len)}` : `«${name}» прокручен`;
      });
      const parts = [
        ...opened.map((v) => `+ «${layerName(scene, v)}»`),
        ...closed.map((v) => `без «${layerName(scene, v)}»`),
        ...scrolled,
      ];
      return {
        sceneId: id,
        stateKey: `${prefix}${stateKeyOf(id, visible, scroll)}`,
        title: scene?.title ?? id,
        stateLabel: parts.length > 0 ? parts.join(" ") : null,
        device: deviceTitle,
        stage: view.stage,
        layers: (scene?.elements ?? [])
          .filter((el) => visible.includes(el.id))
          .flatMap((el) => {
            if (isScrolling(el)) {
              const pano = panoramaOf(el, mediaById);
              if (!pano) return [];
              const pos = clampScroll(scroll[el.id] ?? startAt[el.id] ?? 0, maxScroll(el, pano));
              return seenTiles(el, pano, pos).map((t) => ({ file: t.media.file, x: t.x, y: t.y, w: t.w, h: t.h, crop: t.crop }));
            }
            const media = el.media !== undefined ? mediaById.get(el.media) : undefined;
            return media ? [{ file: media.file, x: el.x, y: el.y, w: el.w ?? media.w, h: el.h ?? media.h }] : [];
          }),
        points,
        runs: runsCount,
      };
    };
    return sceneOrder.filter((id) => viewScenes.has(id)).flatMap((id) => {
      const scene = viewScenes.get(id);
      const initial = (scene?.elements ?? []).filter((el) => !el.hidden).map((el) => el.id);
      const startAt = Object.fromEntries(Object.entries(initialScroll(scene)).filter(([el]) => initial.includes(el)));
      const initialKey = `${view.deviceId}#${stateKeyOf(id, initial, startAt)}`;
      const own = [...missStates.entries()].filter(([, st]) => st.device === view.deviceId && st.scene === id);
      const atEntry = missStates.get(initialKey);
      const others = own.filter(([key]) => key !== initialKey).sort((a, b) => b[1].points.length - a[1].points.length);
      return [
        stateOf(id, initial, startAt, atEntry?.points ?? [], atEntry?.runs ?? 0),
        ...others.map(([, st]) => stateOf(id, st.visible, st.scroll, st.points, st.runs)),
      ];
    });
  });

  const sortedDurations = [...durations].sort((a, b) => a - b);
  const sceneOf = (counter: Map<string, number>) => {
    const top = [...counter.entries()].sort((a, b) => b[1] - a[1])[0];
    return top ? titleOf(top[0]) : null;
  };

  return {
    runs: runs.length,
    withProtocol,
    outcomes: OUTCOMES.map((outcome) => ({ outcome, label: OUTCOME_LABEL[outcome], runs: outcomeCount.get(outcome) ?? 0 })),
    meanShare: shares.length > 0 ? shares.reduce((a, b) => a + b, 0) / shares.length : null,
    pricing: options.pricing ?? null,
    duration: sortedDurations.length > 0
      ? { medianMs: quantile(sortedDurations, 0.5), q1Ms: quantile(sortedDurations, 0.25), q3Ms: quantile(sortedDurations, 0.75), measured: sortedDurations.length }
      : null,
    limitSeconds: scenario.settings?.limitSeconds ?? null,
    misses: {
      perRun: missCounts.length > 0 ? missCounts.reduce((a, b) => a + b, 0) / missCounts.length : 0,
      median: median(missCounts) ?? 0,
      topScene: sceneOf(sceneMisses),
    },
    hints: { runs: hintRuns, topScene: sceneOf(sceneHintRuns) },
    scenes: [...path.map((id) => sceneRow(id, true)), ...off.map((id) => sceneRow(id, false))],
    errors: [...errorRuns.entries()].sort((a, b) => b[1].runs - a[1].runs).slice(0, ERRORS_MAX).map(([key, row]) => {
      const lines = commandLines.get(key);
      if (!lines) return row;
      return {
        ...row,
        lines: [...lines.entries()]
          .map(([line, who]) => ({ line, participants: who.size }))
          .sort((a, b) => b.participants - a.participants)
          .slice(0, LINES_MAX),
      };
    }),
    missMap,
    missRuns: runsWithMisses,
    devices: input.variants.map((v) => ({ id: v.id, title: v.title })),
    device,
    efficiency: {
      median: median(efficiencies),
      runs: efficiencies.length,
      threshold: efficiencyThreshold,
      belowShare: efficiencyThreshold !== null && efficiencies.length > 0
        ? efficiencies.filter((e) => e < efficiencyThreshold).length / efficiencies.length
        : null,
      noOptimum: (device === null ? known : [device]).every((id) => {
        const baked = options.optimum?.[id];
        if (baked) return baked.best === null;
        try {
          return optimumOfView(playable(input, id)).best === null;
        } catch {
          return true;
        }
      }),
    },
    lostness: {
      median: median(lostnesses),
      runs: lostnesses.length,
      overShare: lostnesses.length > 0 ? lostnesses.filter((l) => l > LOST_ABOVE).length / lostnesses.length : null,
    },
    traced: runs.filter(({ fact }) => fact.signals).length,
    distractions: distractionsOf(runs.flatMap(({ fact }) => (fact.signals ? [fact.signals] : [])), (id) => fieldTitle.get(id) ?? id),
  };
}

/**
 * «Отвлечения и вставки» по признакам прогонов со следом (П6-17).
 *
 * @param signals признаки прогонов со следом
 * @param titleOf подпись поля
 * @returns вид блока; `null` — следа нет ни у одного прогона
 */
function distractionsOf(signals: readonly RunSignals[], titleOf: (field: string) => string): DistractionsView | null {
  if (signals.length === 0) return null;
  const fields = (lists: string[][]) => {
    const count = new Map<string, number>();
    for (const list of lists) for (const field of list) if (field !== "") count.set(field, (count.get(field) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([field, runs]) => ({ title: titleOf(field), runs }));
  };
  const away = signals.filter((s) => s.awayMs > 0);
  const out = signals.filter((s) => s.fullscreenExits > 0);
  const foreign = signals.filter((s) => s.foreignPasteFields.length > 0);
  const copied = signals.filter((s) => s.taskCopy);
  return {
    away: { runs: away.length, medianMs: median(away.map((s) => s.awayMs)), overMinute: away.filter((s) => s.awayMs > AWAY_LONG_MS).length },
    fullscreen: { runs: out.length, medianMs: median(out.map((s) => s.fullscreenOutMs)), notReturned: out.filter((s) => s.fullscreenNotReturned).length },
    foreignPaste: { runs: foreign.length, fields: fields(foreign.map((s) => s.foreignPasteFields)) },
    taskCopy: { runs: copied.length, fields: fields(copied.map((s) => s.taskPasteFields)) },
  };
}

/**
 * Разброс исходов для «Что отвечали» таблицы вопросов: варианты — исходы, доля — доля прогонов.
 *
 * @returns разброс либо `null`, когда прогонов нет
 */
export function simulationSpread(answers: readonly unknown[]): { options: Array<{ label: string; count: number; share: number; key: Outcome }>; answered: number } | null {
  const counts = new Map<Outcome, number>();
  let total = 0;
  for (const answer of answers) {
    const run = readSimRun(answer);
    if (!run) continue;
    counts.set(run.outcome, (counts.get(run.outcome) ?? 0) + 1);
    total += 1;
  }
  if (total === 0) return null;
  return {
    options: OUTCOMES.map((outcome) => ({ label: OUTCOME_LABEL[outcome], count: counts.get(outcome) ?? 0, share: ((counts.get(outcome) ?? 0) / total) * 100, key: outcome })),
    answered: total,
  };
}
