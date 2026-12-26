/**
 * @module features/analytics/test/simulation-analytics
 * @description «Сценарий в ИС», этап Э5б: аналитика вопроса-сценария на странице вопроса —
 * согласованный эскиз `docs/wireframes/sim-scenario-analytics.html` (состояние sim-question).
 *
 * Шесть плиток, затем «Исходы», «По сценам», «Типичные ошибки» и «Карта промахов». Данные считает
 * сервер (`GET .../questions/:id/simulation`, `server/services/analytics/simulation-stats.ts`) по
 * тем же условиям страницы, что и ответы задания. Сцены, ошибки и карта — только по прогонам с
 * протоколом: у прогонов из выгрузки LMS его нет, и подпись блока называет, сколько их.
 *
 * Этап К1 (решения 133 и 136): ряд «Неверная команда» — нормализованная строка консоли; шеврон в ячейке раскрывает
 * под рядом строки, как их набрали, с числом участников.
 *
 * Шаг П6 (PLAN_sim_trace_analytics.md, задача 2; эскиз 1.2): страница — вкладками (П6-1), вкладка и устройство — в
 * адресе (`simTab`, `device`); справа в строке вкладок — выбор устройства, когда их у сценария больше одного (П6-4).
 * «Сводка» — восемь плиток с медианами эффективности и потерянности (П6-3), «Исходы», «Отвлечения и вставки» по следу
 * (П6-17), «По сценам» с колонкой «До первого действия» (П6-18), «Типичные ошибки». Карта промахов ушла на вкладку
 * «Карта» (П6-2).
 *
 * Задача 3 плана (эскиз 2.1): вкладка «Маршруты» — `sim-routes.tsx`, свой запрос, открывается только с вкладкой.
 * Задача 5 (эскиз 2.11): вкладка «Прогоны» — `sim-runs.tsx`; «Прогоны с отвлечениями» в блоке «Отвлечения и вставки»
 * открывает её одним шагом истории сразу с фильтром «С отвлечениями».
 */
import type { SimPricing } from "@shared/sim/pricing";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";

import {
  Button, Card, CardBody, CardHeader, DataGrid, Grid, IconButton, Select, Stack, Tabs, Tag, Text,
} from "@skillum/ui-kit";

import { LoadingState } from "@/components/loading-state";
import { pluralize } from "@/lib/i18n";

import { percentOfShare } from "../format";
import { ItemRestTile, missingCaption, Tile } from "./item-breakdown";
import type { ItemRestView } from "./item-rest";
import { Labelled, Scale } from "./question-distribution";
import { num } from "./psychometrics-format";
import { DEVICE_PARAM, useAddressParam, useAddressPatch, withDevice } from "./sim-address";
import { MapTab } from "./sim-map";
import { RoutesTab } from "./sim-routes";
import { RunsTab } from "./sim-runs";
import { TermHint } from "./term-hint";

/** По чему сосчитана «Доля цены»; тест, который сценарий сейчас не оценивает, показывает прежние прогоны с баллом. */
const SHARE_CAPTION: Record<SimPricing, string> = {
  penalties: "по штрафам этого теста",
  axes: "по осям этого теста",
  simulation: "по прогонам с баллом",
  research: "по прогонам с баллом",
};

type Outcome = "success" | "partial" | "fail" | "exited" | "timeout";

/** Ответ `GET .../questions/:questionId/simulation`. */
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
  scenes: Array<{
    id: string;
    title: string;
    /** П6-4: устройство сцены — в разрезе «все устройства» при нескольких устройствах. */
    device: string | null;
    onPath: boolean;
    reached: number;
    medianMs: number | null;
    /** П6-18: медиана от первого входа до первого действия, мс. */
    firstActionMs: number | null;
    missesPerRun: number | null;
    hintShare: number | null;
    flag: { kind: "bottleneck" | "abandon" | "hints" | "detour"; note?: string } | null;
  }>;
  errors: Array<{
    kind: "trap" | "wrong" | "blocked" | "detour" | "command";
    /** У неверной команды — нормализованная строка. */
    text: string;
    where: string;
    runs: number;
    /** Неверная команда: строки, как их набрали, с числом участников. */
    lines?: Array<{ line: string; participants: number }>;
  }>;
  missMap: Array<{
    sceneId: string;
    /** Сцена и открытые в момент промаха слои. */
    stateKey: string;
    title: string;
    /** Чем состояние отличается от входа в сцену; `null` — вид при входе. */
    stateLabel: string | null;
    /** П6-4: устройство состояния, когда в разрезе их несколько. */
    device?: string | null;
    stage: { w: number; h: number };
    /** `crop` — what the frame of a scrolling element cuts off its tile, in image pixels (step 10). */
    layers: Array<{ file: string; x: number; y: number; w: number; h: number; crop?: { top: number; right: number; bottom: number; left: number } }>;
    points: Array<[number, number]>;
    runs: number;
  }>;
  missRuns: number;
  /** П6-4: устройства сценария; выбор — когда их больше одного. */
  devices: Array<{ id: string; title: string }>;
  device: string | null;
  /** П6-3. */
  efficiency: { median: number | null; runs: number; threshold: number | null; belowShare: number | null; noOptimum: boolean };
  lostness: { median: number | null; runs: number; overShare: number | null };
  /** Прогонов со следом. */
  traced: number;
  /** П6-17; `null` — следа нет ни у одного прогона. */
  distractions: {
    away: { runs: number; medianMs: number | null; overMinute: number };
    fullscreen: { runs: number; medianMs: number | null; notReturned: number };
    foreignPaste: { runs: number; fields: Array<{ title: string; runs: number }> };
    taskCopy: { runs: number; fields: Array<{ title: string; runs: number }> };
  } | null;
}

/** Вкладки страницы сценария (П6-1); «Прогоны» приходят задачей 5 плана. */
const SIM_TABS = ["summary", "routes", "map", "runs"] as const;
type SimTab = (typeof SIM_TABS)[number];

/** Параметр адреса: вкладка страницы сценария. */
const TAB_PARAM = "simTab";

/** Цвет исхода — тот же, что в полосе таблицы вопросов. */
const OUTCOME_COLOR: Record<Outcome, string> = {
  success: "var(--ou-success-default)",
  partial: "var(--ou-warning-default)",
  fail: "var(--ou-error-default)",
  exited: "var(--ou-cat-digital)",
  timeout: "var(--ou-cat-bti)",
};

const KIND: Record<SimulationStatsView["errors"][number]["kind"], { label: string; tone: "error" | "warning" | "neutral" }> = {
  trap: { label: "Ловушка", tone: "error" },
  wrong: { label: "Неверное значение", tone: "warning" },
  blocked: { label: "Недоступное действие", tone: "warning" },
  detour: { label: "Шаг в сторону", tone: "neutral" },
  command: { label: "Неверная команда", tone: "warning" },
};

type ErrorView = SimulationStatsView["errors"][number];
/** Строка таблицы ошибок: сама ошибка или исходная строка раскрытой неверной команды. */
type ErrorGridRow = { key: string; error: ErrorView; line?: { line: string; participants: number } };

const errorKey = (row: ErrorView) => `${row.kind}:${row.text}:${row.where}`;

/** «Типичные ошибки»: ряды ошибок; ряд неверной команды раскрывается исходными строками (К1, решение 136). */
export function ErrorsGrid({ errors, withProtocol }: { errors: ErrorView[]; withProtocol: number }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });
  const rows: ErrorGridRow[] = errors.flatMap((error) => {
    const key = errorKey(error);
    const own: ErrorGridRow = { key, error };
    if (!open.has(key) || !error.lines) return [own];
    return [own, ...error.lines.map((line, i) => ({ key: `${key}#${i}`, error, line }))];
  });
  return (
    <DataGrid
      className="tb-psy-grid"
      columns={[
        {
          key: "text", width: "32%", frozen: true, header: "Ошибка",
          render: (row: ErrorGridRow) => {
            if (row.line) return <span className="tb-sim-cmdline tb-sim-cmdline--sub"><Text variant="mono-s">{row.line.line}</Text></span>;
            if (row.error.kind !== "command") return <Labelled label={row.error.text} />;
            const expanded = open.has(row.key);
            return (
              <Stack direction="row" gap={1} align="center">
                {row.error.lines?.length ? (
                  <IconButton
                    variant="ghost"
                    size="s"
                    aria-label={expanded ? "Свернуть исходные строки" : "Показать исходные строки"}
                    aria-expanded={expanded}
                    icon={expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    onClick={() => toggle(row.key)}
                  />
                ) : null}
                <span className="tb-sim-cmdline"><Text variant="mono-s">{row.error.text}</Text></span>
              </Stack>
            );
          },
        },
        {
          key: "kind", width: "20%", align: "center" as const, header: "Вид",
          render: (row: ErrorGridRow) => (row.line ? null : <Tag tone={KIND[row.error.kind].tone} size="s">{KIND[row.error.kind].label}</Tag>),
        },
        {
          key: "where", width: "28%", header: "Где",
          render: (row: ErrorGridRow) => (row.line
            ? <Text variant="body-s" tone="muted">{`участников ${row.line.participants}`}</Text>
            : <Text variant="body-s">{row.error.where}</Text>),
        },
        {
          key: "runs", width: "20%", align: "center" as const, header: <TermHint entry="simErrorRuns" />,
          render: (row: ErrorGridRow) => (row.line ? null : <Scale share={row.error.runs / withProtocol} />),
        },
      ]}
      rows={rows}
      rowKey={(row) => row.key}
    />
  );
}

const FLAG: Record<NonNullable<SimulationStatsView["scenes"][number]["flag"]>["kind"], { label: string; tone: "warning" | "neutral" }> = {
  bottleneck: { label: "Узкое место", tone: "warning" },
  abandon: { label: "Бросают", tone: "warning" },
  hints: { label: "Частая подсказка", tone: "warning" },
  detour: { label: "Шаг в сторону", tone: "neutral" },
};

/** Длительность «2:41». */
function clock(ms: number): string {
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function runsWord(n: number): string {
  return `${n} ${pluralize(n, "прогон", "прогона", "прогонов")}`;
}

/** Разбора вопроса нет — ни одного прохождения в расчёте. */
const NO_ITEM_REST: ItemRestView = { itemRest: null, itemRestPassages: 0, itemRestGap: "fewPassages", observations: 0 };

/** Свойства панели. */
export interface SimulationAnalyticsProps {
  testId: string;
  questionId: string;
  /** Условия страницы — те же, что у ответов задания. */
  search: string;
  /** Дискриминативность из разбора вопроса; `null` — разбора нет. */
  itemRest: ItemRestView | null;
  topicName?: string;
  /** Порог наблюдений аналитики: медианы на меньшем числе прогонов — «мало данных» (эскиз 1.2). */
  minObservations?: number;
}

/** Признак блока «Отвлечения и вставки»: подпись, число прогонов и «Подробно». */
interface DistractionRow {
  key: string;
  label: string;
  runs: number;
  detail: string;
}

/** «в «Тему» — 5 %, в «Рег. номер» — 1 %»: поля с долей прогонов со следом. */
function fieldShares(fields: Array<{ title: string; runs: number }>, traced: number): string {
  return fields.map((f) => `в «${f.title}» — ${percentOfShare(f.runs / traced)}`).join(", ");
}

/** «Рег. номер» и «Тему» — перечень полей. */
function fieldList(fields: Array<{ title: string }>): string {
  const names = fields.map((f) => `«${f.title}»`);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} и ${names[names.length - 1]}` : names[0] ?? "";
}

/**
 * Ряды «Отвлечений и вставок» (П6-17, эскиз 1.2). Подписи не называют признак нарушением.
 *
 * @param d признаки по прогонам со следом
 * @param traced прогонов со следом
 */
function distractionRows(d: NonNullable<SimulationStatsView["distractions"]>, traced: number): DistractionRow[] {
  const share = (n: number) => percentOfShare(n / traced);
  return [
    {
      key: "away",
      label: "Уходили со вкладки",
      runs: d.away.runs,
      detail: d.away.runs === 0 ? "" : `медиана ${clock(d.away.medianMs ?? 0)} · дольше минуты — у ${share(d.away.overMinute)}`,
    },
    {
      key: "fullscreen",
      label: "Выходили из полного экрана",
      runs: d.fullscreen.runs,
      detail: d.fullscreen.runs === 0
        ? ""
        : `медиана ${clock(d.fullscreen.medianMs ?? 0)} · ${d.fullscreen.notReturned === 0 ? "все вернулись" : `не вернулись — ${share(d.fullscreen.notReturned)}`}`,
    },
    {
      key: "paste",
      label: "Вставляли текст не из сценария",
      runs: d.foreignPaste.runs,
      detail: fieldShares(d.foreignPaste.fields, traced),
    },
    {
      key: "copy",
      label: "Копировали текст задания",
      runs: d.taskCopy.runs,
      detail: d.taskCopy.runs === 0
        ? ""
        : d.taskCopy.fields.length > 0
          ? `вставляли в ${fieldList(d.taskCopy.fields)}; само по себе не нарушение`
          : "само по себе не нарушение",
    },
  ];
}

/** Свойства вкладки «Сводка». */
interface SummaryProps {
  data: SimulationStatsView;
  itemRest: ItemRestView | null;
  topicName?: string;
  minObservations: number;
  /** «Прогоны с отвлечениями»: вкладка «Прогоны» с фильтром. */
  onDistractedRuns: () => void;
}

/**
 * Вкладка «Сводка» (эскиз 1.2): восемь плиток, «Исходы», «Отвлечения и вставки», «По сценам», «Типичные ошибки».
 *
 * @param props - данные страницы, коэффициент разбора и тема
 */
function SummaryTab({ data, itemRest, topicName, minObservations, onDistractedRuns }: SummaryProps) {
  const count = (o: Outcome) => data.outcomes.find(x => x.outcome === o)?.runs ?? 0;
  const share = (n: number) => (data.runs > 0 ? n / data.runs : 0);
  const noProtocol = data.withProtocol === 0;
  const protocolNote = data.withProtocol === data.runs
    ? runsWord(data.runs)
    : `протокол есть у ${data.withProtocol} ${pluralize(data.withProtocol, "прогона", "прогонов", "прогонов")} из ${data.runs}: у загруженных из выгрузки LMS его нет`;
  const eff = data.efficiency;
  const lost = data.lostness;
  const distractions = data.distractions;

  return (
    <Stack gap={4}>
      <Grid cols={4} gap={1}>
        <Tile
          entry="simGoal"
          value={percentOfShare(share(count("success") + count("partial")))}
          caption={`полностью ${percentOfShare(share(count("success")))}, частично ${percentOfShare(share(count("partial")))}`}
        />
        {data.meanShare === null
          ? <Tile entry="simShare" value="нет данных" empty caption="баллов у прогонов нет" />
          : <Tile entry="simShare" value={num(data.meanShare)} caption={SHARE_CAPTION[data.pricing ?? "simulation"]} />}
        <ItemRestTile entry="simItemRest" view={itemRest ?? NO_ITEM_REST} topicName={topicName} />
        {data.duration === null
          ? <Tile entry="simDuration" value="нет данных" empty caption="длительность не измерялась" />
          : (
            <Tile
              entry="simDuration"
              value={clock(data.duration.medianMs)}
              caption={`половина прогонов ${clock(data.duration.q1Ms)} — ${clock(data.duration.q3Ms)}${data.limitSeconds ? ` · лимит ${clock(data.limitSeconds * 1000)}` : ""}`}
            />
          )}
        <Tile
          entry="simMisses"
          value={num(data.misses.perRun, 1)}
          caption={`медиана ${num(data.misses.median, 0)}${data.misses.topScene ? ` · больше всего в «${data.misses.topScene}»` : ""}`}
        />
        <Tile
          entry="simHints"
          value={percentOfShare(share(data.hints.runs))}
          caption={data.hints.topScene ? `чаще всего в «${data.hints.topScene}»` : "подсказок не было"}
        />
        {eff.median !== null && eff.runs < minObservations
          ? <Tile entry="simEfficiency" value="мало данных" empty caption={missingCaption(minObservations, eff.runs)} />
          : eff.median === null
          ? (
            <Tile
              entry="simEfficiency"
              value="нет данных"
              empty
              caption={eff.noOptimum
                ? "у сценария нет маршрутов и целевого финала"
                : noProtocol ? "протоколов нет" : "ни один прогон с протоколом не дошёл до финала"}
            />
          )
          : (
            <Tile
              entry="simEfficiency"
              value={num(eff.median)}
              caption={`по ${eff.runs} ${pluralize(eff.runs, "прогону", "прогонам", "прогонам")}, дошедшим до финала${eff.threshold !== null && eff.belowShare !== null ? ` · ниже порога ${num(eff.threshold, 1)} — ${percentOfShare(eff.belowShare)}` : ""}`}
            />
          )}
        {lost.median !== null && lost.runs < minObservations
          ? <Tile entry="simLostness" value="мало данных" empty caption={missingCaption(minObservations, lost.runs)} />
          : lost.median === null
          ? <Tile entry="simLostness" value="нет данных" empty caption={noProtocol ? "протоколов нет" : "у сценария нет лучшего маршрута"} />
          : (
            <Tile
              entry="simLostness"
              value={num(lost.median)}
              caption={`по ${lost.runs} ${pluralize(lost.runs, "прогону", "прогонам", "прогонам")} с протоколом · больше 0,4 — у ${percentOfShare(lost.overShare)}`}
            />
          )}
      </Grid>

      <Card variant="outlined">
        <CardHeader title="Исходы" subtitle={`Чем закончились прогоны · ${runsWord(data.runs)}`} />
        <CardBody>
          <DataGrid
            className="tb-psy-grid"
            columns={[
              { key: "label", width: "40%", frozen: true, header: "Исход", render: (row: typeof data.outcomes[number]) => <Labelled label={row.label} color={OUTCOME_COLOR[row.outcome]} /> },
              { key: "runs", width: "15%", align: "center" as const, header: "Прогонов", render: (row: typeof data.outcomes[number]) => <Text variant="body-s">{row.runs}</Text> },
              { key: "share", width: "45%", align: "center" as const, header: "Доля", render: (row: typeof data.outcomes[number]) => <Scale share={share(row.runs)} color={OUTCOME_COLOR[row.outcome]} /> },
            ]}
            rows={data.outcomes}
            rowKey={row => row.outcome}
          />
        </CardBody>
      </Card>

      {distractions && data.traced > 0 ? (
        <Card variant="outlined">
          <CardHeader
            title="Отвлечения и вставки"
            subtitle={`По следу ${data.traced} ${pluralize(data.traced, "прогона", "прогонов", "прогонов")}${data.traced < data.runs ? ` из ${data.runs} · у прогонов без следа не известно` : ""}`}
            trail={<Button variant="secondary" size="s" onClick={onDistractedRuns}>Прогоны с отвлечениями</Button>}
          />
          <CardBody>
            <DataGrid
              className="tb-psy-grid"
              columns={[
                { key: "label", width: "34%", frozen: true, header: "Признак", render: (row: DistractionRow) => <Labelled label={row.label} /> },
                { key: "runs", width: "22%", align: "center" as const, header: <TermHint entry="simDistractionRuns" />, render: (row: DistractionRow) => <Scale share={row.runs / data.traced} /> },
                { key: "detail", width: "44%", header: "Подробно", render: (row: DistractionRow) => <Text variant="body-s">{row.detail}</Text> },
              ]}
              rows={distractionRows(distractions, data.traced)}
              rowKey={row => row.key}
            />
          </CardBody>
        </Card>
      ) : null}

      <Card variant="outlined">
        <CardHeader title="По сценам" subtitle={`В порядке основного пути · ${protocolNote}`} />
        <CardBody>
          {noProtocol ? (
            <Text variant="body-s" tone="muted">Протоколов нет: прогоны загружены из выгрузки LMS.</Text>
          ) : (
            <DataGrid
              className="tb-psy-grid"
              columns={[
                { key: "title", width: "24%", frozen: true, header: "Сцена", render: (row: typeof data.scenes[number]) => <Labelled label={row.title} sub={[row.device, row.onPath ? null : "вне основного пути"].filter(Boolean).join(" · ") || undefined} /> },
                { key: "reached", width: "17%", align: "center" as const, header: <TermHint entry="simReach" />, render: (row: typeof data.scenes[number]) => <Scale share={row.reached / data.withProtocol} /> },
                { key: "time", width: "11%", align: "center" as const, header: <TermHint entry="simSceneTime" />, render: (row: typeof data.scenes[number]) => <Text variant="body-s" tone={row.medianMs === null ? "muted" : undefined}>{row.medianMs === null ? "—" : clock(row.medianMs)}</Text> },
                { key: "first", width: "12%", align: "center" as const, header: <TermHint entry="simFirstAction" />, render: (row: typeof data.scenes[number]) => <Text variant="body-s" tone={row.firstActionMs === null ? "muted" : undefined}>{row.firstActionMs === null ? "—" : clock(row.firstActionMs)}</Text> },
                { key: "misses", width: "11%", align: "center" as const, header: <TermHint entry="simSceneMisses" />, render: (row: typeof data.scenes[number]) => <Text variant="body-s" tone={row.missesPerRun === null ? "muted" : undefined}>{row.missesPerRun === null ? "—" : num(row.missesPerRun, 1)}</Text> },
                { key: "hint", width: "10%", align: "center" as const, header: <TermHint entry="simSceneHint" />, render: (row: typeof data.scenes[number]) => <Text variant="body-s" tone={row.hintShare === null ? "muted" : undefined}>{row.hintShare === null ? "—" : percentOfShare(row.hintShare)}</Text> },
                {
                  key: "flag", width: "15%", align: "center" as const, header: "Что не так",
                  render: (row: typeof data.scenes[number]) => (row.flag ? (
                    <Stack gap={1} align="center">
                      <Tag tone={FLAG[row.flag.kind].tone} size="s">{FLAG[row.flag.kind].label}</Tag>
                      {row.flag.note ? <Text variant="body-xs" tone="muted">{row.flag.note}</Text> : null}
                    </Stack>
                  ) : null),
                },
              ]}
              rows={data.scenes}
              rowKey={row => row.id}
            />
          )}
        </CardBody>
      </Card>

      <Card variant="outlined">
        <CardHeader title="Типичные ошибки" subtitle="Ловушки, неверные значения и команды, недоступные действия и шаги в сторону · по доле прогонов с протоколом" />
        <CardBody>
          {data.errors.length === 0 ? (
            <Text variant="body-s" tone="muted">{noProtocol ? "Протоколов нет: прогоны загружены из выгрузки LMS." : "Ошибок не было."}</Text>
          ) : (
            <ErrorsGrid errors={data.errors} withProtocol={data.withProtocol} />
          )}
        </CardBody>
      </Card>
    </Stack>
  );
}

/**
 * Аналитика вопроса-сценария: вкладки и выбор устройства над ними (П6-1, П6-4).
 *
 * @param props - тест, вопрос, условия страницы и коэффициент разбора
 * @returns строка вкладок и содержимое открытой
 */
export function SimulationAnalytics({ testId, questionId, search, itemRest, topicName, minObservations = 0 }: SimulationAnalyticsProps) {
  const [tabParam, setTab] = useAddressParam(TAB_PARAM);
  const [device, setDevice] = useAddressParam(DEVICE_PARAM);
  const patchAddress = useAddressPatch();
  const tab: SimTab = (SIM_TABS as readonly string[]).includes(tabParam) ? (tabParam as SimTab) : "summary";
  const url = `/api/analytics/tests/${testId}/questions/${questionId}/simulation${withDevice(search, device)}`;
  const { data, isLoading } = useQuery<SimulationStatsView>({ queryKey: [url] });

  if (isLoading || !data) return <LoadingState message="Считаем прогоны..." />;

  return (
    <Stack gap={4}>
      <Stack direction="row" gap={4} align="center" justify="between">
        <Stack grow gap={0}>
          <Tabs
            value={tab}
            onChange={(id: string) => setTab(id === "summary" ? "" : id)}
            hidePanel
            listAriaLabel="Разделы аналитики сценария"
            items={[
              { id: "summary", label: "Сводка" },
              { id: "routes", label: "Маршруты" },
              { id: "map", label: "Карта" },
              { id: "runs", label: "Прогоны" },
            ]}
          />
        </Stack>
        {data.devices.length > 1 ? (
          <Stack direction="row" gap={2} align="center">
            <Text variant="body-s" tone="muted">Устройство</Text>
            <Select
              size="s"
              aria-label="Устройство"
              value={data.device ?? ""}
              onChange={(value: string) => setDevice(value)}
              options={[{ value: "", label: "Все устройства" }, ...data.devices.map(d => ({ value: d.id, label: d.title }))]}
            />
          </Stack>
        ) : null}
      </Stack>
      {tab === "map"
        ? <MapTab testId={testId} questionId={questionId} query={withDevice(search, device)} summary={data} />
        : tab === "routes"
          ? <RoutesTab testId={testId} questionId={questionId} query={withDevice(search, device)} />
          : tab === "runs"
            ? <RunsTab testId={testId} questionId={questionId} query={withDevice(search, device)} />
            : (
              <SummaryTab
                data={data}
                itemRest={itemRest}
                topicName={topicName}
                minObservations={minObservations}
                onDistractedRuns={() => patchAddress({ [TAB_PARAM]: "runs", runAway: "with" })}
              />
            )}
    </Stack>
  );
}
