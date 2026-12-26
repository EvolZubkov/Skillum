/**
 * @module features/analytics/test/sim-runs
 * @description Шаг П6 (PLAN_sim_trace_analytics.md, задача 5; П6-6, П6-7, П6-17; эскиз 2.11 `sim-runs`): вкладка
 * «Прогоны» страницы вопроса-сценария — прогоны по одному, из которых открывается воспроизведение.
 *
 * Строка — ответ: участник (как во вкладке «Прохождения», обезличенный импорт — псевдонимом), когда, устройство,
 * исход, маршрут, эффективность, потерянность, время, отвлечения и след. Прогон, замененный повторным в той же
 * попытке, строкой не становится. Кнопка строки открывает воспроизведение в новой вкладке браузера: по следу или,
 * когда следа нет, по протоколу; у прохождения из выгрузки LMS нет ни того, ни другого — кнопки нет.
 *
 * Фильтры «Исход», «Отвлечения», «След» и порядок живут в адресе (`runOutcome`, `runAway`, `runTrace`, `runSort`):
 * «Прогоны с отвлечениями» на «Сводке» открывает вкладку сразу с фильтром. Порядок и фильтры применяет сервер
 * (`GET .../questions/:id/simulation/runs`, `server/services/analytics/simulation-runs.ts`), список приходит порциями
 * при прокрутке, как ответы задания (Э4а).
 *
 * Отсюда же — подписи прогона для окна «Детали попытки» (П6-15): тег исхода, признак следа, отвлечения словами.
 */
import { useInfiniteQuery } from "@tanstack/react-query";
import { Play } from "lucide-react";

import { Card, CardBody, CardHeader, DataGrid, IconButton, Select, Stack, Tag, Text } from "@skillum/ui-kit";

import { LoadingState } from "@/components/loading-state";
import { pluralize } from "@/lib/i18n";

import { runReplayHref } from "../levels/analytics-routes";
import { num } from "./psychometrics-format";
import { useAddressParam } from "./sim-address";
import { clock } from "./sim-map-blocks";
import { TermHint } from "./term-hint";

/** Исход прогона — как его называет протокол. */
export type RunOutcome = "success" | "partial" | "fail" | "exited" | "timeout" | "finale" | "declared";

/** След прогона (П6-7). */
export type RunTraceState = "recorded" | "truncated" | "expired" | "missing" | "none";

/** Отвлечения прогона со следом (П6-17). */
export interface RunDistractions {
  awayCount: number;
  awayMs: number;
  fullscreenExits: number;
  fullscreenOutMs: number;
  foreignPaste: boolean;
}

/** Прогон, как его отдаёт сервер: строка списка и поле `run` ответа в деталях попытки. */
export interface RunSummaryView {
  key: string | null;
  outcome: RunOutcome;
  outcomeLabel: string;
  device: string | null;
  route: { kind: "route"; title: string } | { kind: "off" } | null;
  efficiency: number | null;
  lostness: number | null;
  durationMs: number | null;
  misses: number;
  hints: number;
  distractions: RunDistractions | null;
  trace: RunTraceState;
  replay: "trace" | "protocol" | null;
}

/** Строка вкладки «Прогоны». */
export interface RunRowView extends RunSummaryView {
  attemptId: string;
  who: string;
  at: string | null;
}

/** Порция `GET .../simulation/runs`. */
export interface SimulationRunsView {
  runs: number;
  traced: number;
  total: number;
  offset: number;
  rows: RunRowView[];
  outcomes: Array<{ value: RunOutcome; label: string }>;
}

/** Сколько строк в порции. */
const PAGE = 50;

/** Порядок по умолчанию: новые сверху. */
const DEFAULT_SORT = "at:desc";

/** Тон тега исхода — как на эскизе 2.11. */
const OUTCOME_TONE: Record<RunOutcome, "success" | "warning" | "error" | "neutral"> = {
  success: "success",
  finale: "success",
  partial: "warning",
  fail: "error",
  exited: "neutral",
  timeout: "neutral",
  declared: "neutral",
};

/** Признак следа словами и тоном. */
const TRACE: Record<RunTraceState, { label: string; tone: "success" | "warning" | "neutral"; outline: boolean }> = {
  recorded: { label: "Записан", tone: "success", outline: true },
  truncated: { label: "Обрезан", tone: "warning", outline: true },
  expired: { label: "Удалён по сроку", tone: "neutral", outline: false },
  missing: { label: "Не записан", tone: "neutral", outline: false },
  none: { label: "Не пишется", tone: "neutral", outline: false },
};

/** Тег исхода прогона. */
export function RunOutcomeTag({ run }: { run: Pick<RunSummaryView, "outcome" | "outcomeLabel"> }) {
  return <Tag tone={OUTCOME_TONE[run.outcome]} size="s">{run.outcomeLabel}</Tag>;
}

/** Тег признака следа. */
export function RunTraceTag({ trace }: { trace: RunTraceState }) {
  const t = TRACE[trace];
  return <Tag tone={t.tone} variant={t.outline ? "outline" : undefined} size="s">{t.label}</Tag>;
}

/**
 * Отвлечения прогона словами: «нет», «вставка извне», «ушёл со вкладки · 0:41», «ушёл 3 раза · 1:52».
 *
 * @param d отвлечения; `null` — следа нет
 * @returns подпись; `null` — неизвестно (прочерк)
 */
export function distractionsText(d: RunDistractions | null): string | null {
  if (!d) return null;
  const parts: string[] = [];
  if (d.awayCount > 1) parts.push(`ушёл ${d.awayCount} ${pluralize(d.awayCount, "раз", "раза", "раз")} · ${clock(d.awayMs)}`);
  else if (d.awayCount === 1 || d.awayMs > 0) parts.push(`ушёл со вкладки · ${clock(d.awayMs)}`);
  if (d.fullscreenExits > 1) parts.push(`выходил из полного экрана ${d.fullscreenExits} ${pluralize(d.fullscreenExits, "раз", "раза", "раз")} · ${clock(d.fullscreenOutMs)}`);
  else if (d.fullscreenExits === 1) parts.push(`вышел из полного экрана · ${clock(d.fullscreenOutMs)}`);
  if (d.foreignPaste) parts.push("вставка извне");
  return parts.length === 0 ? "нет" : parts.join(", ");
}

/** Маршрут прогона словами; `null` — не дошёл до финала или нет протокола. */
export function routeText(route: RunSummaryView["route"]): string | null {
  if (!route) return null;
  return route.kind === "route" ? route.title : "вне маршрутов";
}

/** Подпись кнопки воспроизведения. */
export function replayLabel(replay: RunSummaryView["replay"]): string {
  return replay === "protocol" ? "Воспроизвести по протоколу" : "Воспроизвести прогон";
}

/**
 * Открыть воспроизведение прогона в новой вкладке браузера (П6-9).
 *
 * @param testId тест
 * @param questionId вопрос-сценарий
 * @param key ключ прогона
 */
export function openReplay(testId: string, questionId: string, key: string): void {
  window.open(runReplayHref(testId, questionId, key), "_blank", "noopener");
}

/** «24.12.2026 14:05». */
function when(at: string | null): string | null {
  if (!at) return null;
  return new Date(at).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "");
}

/** Прочерк в ячейке: значения нет. */
function Dash() {
  return <Text variant="body-s" tone="muted">—</Text>;
}

/** Значение ячейки или прочерк. */
function Cell({ value }: { value: string | null }) {
  return value === null ? <Dash /> : <Text variant="body-s">{value}</Text>;
}

/** Свойства вкладки. */
export interface RunsTabProps {
  testId: string;
  questionId: string;
  /** Условия страницы с устройством (`?…` или пусто). */
  query: string;
}

/**
 * Вкладка «Прогоны».
 *
 * @param props - тест, вопрос и условия страницы
 * @returns блок «Прогоны»
 */
export function RunsTab({ testId, questionId, query }: RunsTabProps) {
  const [outcome, setOutcome] = useAddressParam("runOutcome");
  const [away, setAway] = useAddressParam("runAway");
  const [trace, setTrace] = useAddressParam("runTrace");
  const [sortParam, setSort] = useAddressParam("runSort");
  const sort = sortParam || DEFAULT_SORT;
  const [sortKey, sortDir] = sort.split(":") as [string, "asc" | "desc"];

  const list = useInfiniteQuery<SimulationRunsView>({
    queryKey: ["sim-runs", testId, questionId, query, outcome, away, trace, sort],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams(query.replace(/^\?/, ""));
      if (outcome) params.set("runOutcome", outcome);
      if (away) params.set("runAway", away);
      if (trace) params.set("runTrace", trace);
      params.set("runSort", sort);
      params.set("offset", String(pageParam as number));
      params.set("limit", String(PAGE));
      const response = await fetch(`/api/analytics/tests/${testId}/questions/${questionId}/simulation/runs?${params.toString()}`, { credentials: "include" });
      if (!response.ok) throw new Error(String(response.status));
      return response.json() as Promise<SimulationRunsView>;
    },
    getNextPageParam: (last) => (last.offset + last.rows.length < last.total ? last.offset + last.rows.length : undefined),
  });

  const first = list.data?.pages[0];
  if (list.isLoading || !first) {
    return list.isError
      ? <Text variant="body-s" tone="muted">Прогоны прочитать не удалось</Text>
      : <LoadingState message="Читаем прогоны..." />;
  }
  const rows = list.data!.pages.flatMap((page) => page.rows);
  const subtitle = [
    `${first.runs} ${pluralize(first.runs, "прогон", "прогона", "прогонов")}`,
    `след записан у ${first.traced}`,
    sort === DEFAULT_SORT ? "новые сверху" : null,
  ].filter(Boolean).join(" · ");

  return (
    <Card variant="outlined">
      <CardHeader
        title="Прогоны"
        subtitle={subtitle}
        trail={(
          <Stack direction="row" gap={2} align="center">
            <Select
              size="s"
              aria-label="Исход"
              value={outcome}
              onChange={(value: string) => setOutcome(value)}
              options={[{ value: "", label: "Все исходы" }, ...first.outcomes.map((o) => ({ value: o.value, label: o.label }))]}
            />
            <Select
              size="s"
              aria-label="Отвлечения"
              value={away}
              onChange={(value: string) => setAway(value)}
              options={[
                { value: "", label: "Любые отвлечения" },
                { value: "with", label: "С отвлечениями" },
                { value: "without", label: "Без отвлечений" },
              ]}
            />
            <Select
              size="s"
              aria-label="След"
              value={trace}
              onChange={(value: string) => setTrace(value)}
              options={[
                { value: "", label: "Любой след" },
                ...(Object.keys(TRACE) as RunTraceState[]).map((value) => ({ value, label: TRACE[value].label })),
              ]}
            />
          </Stack>
        )}
      />
      <CardBody>
        <DataGrid
          className="tb-psy-grid"
          columns={[
            { key: "who", width: "10%", frozen: true, sortable: true, header: "Участник", render: (row: RunRowView) => <Text variant="body-s" weight="medium">{row.who}</Text> },
            { key: "at", width: "10%", sortable: true, header: "Когда", render: (row: RunRowView) => <Cell value={when(row.at)} /> },
            { key: "device", width: "9%", sortable: true, header: "Устройство", render: (row: RunRowView) => <Cell value={row.device} /> },
            { key: "outcome", width: "11%", sortable: true, header: "Исход", render: (row: RunRowView) => <RunOutcomeTag run={row} /> },
            { key: "route", width: "11%", sortable: true, header: "Маршрут", render: (row: RunRowView) => <Cell value={routeText(row.route)} /> },
            { key: "efficiency", width: "10%", align: "center" as const, sortable: true, header: "Эффективность", render: (row: RunRowView) => <Cell value={row.efficiency === null ? null : num(row.efficiency, 2)} /> },
            { key: "lostness", width: "10%", align: "center" as const, sortable: true, header: "Потерянность", render: (row: RunRowView) => <Cell value={row.lostness === null ? null : num(row.lostness, 2)} /> },
            { key: "duration", width: "7%", align: "center" as const, sortable: true, header: "Время", render: (row: RunRowView) => <Cell value={row.durationMs === null ? null : clock(row.durationMs)} /> },
            {
              key: "distractions", width: "11%", header: <TermHint entry="simRunDistractions" />,
              render: (row: RunRowView) => {
                const text = distractionsText(row.distractions);
                return text === null || text === "нет" ? <Text variant="body-s" tone="muted">{text ?? "—"}</Text> : <Text variant="body-s">{text}</Text>;
              },
            },
            { key: "trace", width: "9%", sortable: true, header: <TermHint entry="simRunTrace" />, render: (row: RunRowView) => <RunTraceTag trace={row.trace} /> },
            {
              key: "play", width: 44, header: "",
              render: (row: RunRowView) => (row.key && row.replay ? (
                <IconButton
                  variant="ghost"
                  size="s"
                  icon={<Play size={14} />}
                  aria-label={replayLabel(row.replay)}
                  title={replayLabel(row.replay)}
                  onClick={() => openReplay(testId, questionId, row.key!)}
                />
              ) : null),
            },
          ]}
          rows={rows}
          rowKey={(row) => row.attemptId}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={(key: string, dir: "asc" | "desc") => setSort(`${key}:${dir}` === DEFAULT_SORT ? "" : `${key}:${dir}`)}
          hasMore={list.hasNextPage}
          total={first.total}
          loadingMore={list.isFetchingNextPage}
          onLoadMore={() => void list.fetchNextPage()}
          emptyMessage={first.runs === 0 ? "Прогонов пока нет" : "Под условия не подошёл ни один прогон"}
        />
      </CardBody>
    </Card>
  );
}
