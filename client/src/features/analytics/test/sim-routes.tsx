/**
 * @module features/analytics/test/sim-routes
 * @description Шаг П6 (PLAN_sim_trace_analytics.md, задача 3, П6-5; эскиз 2.1 `sim-routes`): вкладка «Маршруты»
 * страницы вопроса-сценария.
 *
 * Два блока, оба — по прогонам с протоколом:
 *
 *   - «Маршруты» — объявленные маршруты сценария: оценка, доля прогонов, медианы эффективности, стоимости против
 *     стоимости маршрута и времени; затем «Вне маршрутов» и «Не дошли до финала». У сценария без маршрутов блока нет.
 *   - «Потоки» — самые частые пути по сценам цепочками, у пути — доля прогонов и чем кончился; выбор этапа укорачивает
 *     цепочки до сцен этапа; наведение на сцену цепочки — сколько прогонов шли тем же путём до неё.
 *
 * Без протокола у всех прогонов — пустое состояние «Маршруты считаются по протоколу». Данные считает сервер
 * (`GET .../questions/:id/simulation/routes`, `server/services/analytics/simulation-routes.ts`) по тем же условиям
 * страницы и устройству, что и «Сводка».
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";

import { Card, CardBody, CardHeader, DataGrid, EmptyState, Select, Stack, Tag, Text } from "@skillum/ui-kit";

import { LoadingState } from "@/components/loading-state";
import { ROUTE_COLORS } from "@/features/sim-editor/tree/tree-model";
import { pluralize } from "@/lib/i18n";

import { percentOfShare } from "../format";
import { FloatingHint } from "./floating-hint";
import { Labelled, Scale } from "./question-distribution";
import { num } from "./psychometrics-format";
import { TermHint } from "./term-hint";

/** Исход прогона — как его называет протокол. */
type RunOutcome = "success" | "partial" | "fail" | "exited" | "timeout" | "finale" | "declared";

/** Ответ `GET .../questions/:questionId/simulation/routes`. */
export interface SimulationRoutesView {
  runs: number;
  withProtocol: number;
  routes: Array<{
    id: string;
    title: string;
    /** П6-4: устройство маршрута — только когда в разрезе несколько устройств. */
    device: string | null;
    rating: number;
    /** Место маршрута в сценарии: цвет его метки, как в редакторе. */
    index: number;
    runs: number;
    efficiency: number | null;
    cost: number | null;
    routeCost: number | null;
    durationMs: number | null;
  }>;
  offRoutes: { runs: number; efficiency: number | null; cost: number | null; optimum: number | null; durationMs: number | null };
  unfinished: { runs: number; durationMs: number | null };
  stages: Array<{ id: string; title: string }>;
  /** По этапу; `""` — все сцены. */
  flows: Record<string, {
    runs: number;
    paths: Array<{
      steps: Array<{ title: string; repeat: number; prefixRuns: number }>;
      runs: number;
      end: { kind: "route"; title: string; index: number } | { kind: "off" } | { kind: "outcome"; outcome: RunOutcome; label: string };
    }>;
    others: { paths: number; runs: number; maxShare: number } | null;
  }>;
}

type FlowsView = SimulationRoutesView["flows"][string];
type FlowPath = FlowsView["paths"][number];

/** Тон метки исхода в «Чем кончился»: провал — ошибка, недоход — предупреждение. */
const OUTCOME_TONE: Record<RunOutcome, "success" | "warning" | "error" | "neutral"> = {
  success: "success",
  partial: "warning",
  fail: "error",
  exited: "warning",
  timeout: "warning",
  finale: "success",
  declared: "neutral",
};

/** Длительность «2:41». */
function clock(ms: number): string {
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Число без лишних нулей: «1», «0,8», «13,5». */
function short(value: number): string {
  return String(Number(value.toFixed(2))).replace(".", ",");
}

/** Строка таблицы «Маршруты». */
interface RouteGridRow {
  key: string;
  title: string;
  sub?: string;
  color?: string;
  rating: number | null;
  runs: number;
  efficiency: number | null;
  /** «13 из 11»; `null` — не считается. */
  cost: string | null;
  durationMs: number | null;
}

/** «13 из 11»: медиана стоимости прогона против стоимости маршрута (или оптимума). */
function costText(cost: number | null, of: number | null): string | null {
  if (cost === null) return null;
  return of === null ? short(cost) : `${short(cost)} из ${short(of)}`;
}

/** Ряды «Маршрутов»: маршруты сценария, «Вне маршрутов», «Не дошли до финала». */
function routeRows(data: SimulationRoutesView): RouteGridRow[] {
  return [
    ...data.routes.map((r) => ({
      key: `route:${r.id}`,
      title: r.title,
      ...(r.device ? { sub: r.device } : {}),
      color: ROUTE_COLORS[r.index % ROUTE_COLORS.length],
      rating: r.rating,
      runs: r.runs,
      efficiency: r.efficiency,
      cost: costText(r.cost, r.routeCost),
      durationMs: r.durationMs,
    })),
    {
      key: "off",
      title: "Вне маршрутов",
      sub: "дошли до финала, но не всеми вехами одного маршрута",
      rating: null,
      runs: data.offRoutes.runs,
      efficiency: data.offRoutes.efficiency,
      cost: costText(data.offRoutes.cost, data.offRoutes.optimum),
      durationMs: data.offRoutes.durationMs,
    },
    {
      key: "unfinished",
      title: "Не дошли до финала",
      sub: "вышли досрочно, время, провал",
      rating: null,
      runs: data.unfinished.runs,
      efficiency: null,
      cost: null,
      durationMs: data.unfinished.durationMs,
    },
  ];
}

/** Прочерк или значение. */
function Value({ text }: { text: string | null }) {
  return <Text variant="body-s" tone={text === null ? "muted" : undefined}>{text ?? "—"}</Text>;
}

/** Таблица «Маршруты». */
function RoutesGrid({ data }: { data: SimulationRoutesView }) {
  return (
    <DataGrid
      className="tb-psy-grid"
      columns={[
        {
          key: "title", width: "30%", frozen: true, header: "Маршрут",
          render: (row: RouteGridRow) => (row.color ? (
            <Stack direction="row" gap={2} align="center">
              <span className="tb-sim-route-dot" style={{ background: row.color }} aria-hidden="true" />
              {row.sub ? <Labelled label={row.title} sub={row.sub} /> : <span>{row.title}</span>}
            </Stack>
          ) : <Labelled label={row.title} sub={row.sub} />),
        },
        { key: "rating", width: "12%", align: "center" as const, header: <TermHint entry="simRouteRating" />, render: (row: RouteGridRow) => <Value text={row.rating === null ? null : short(row.rating)} /> },
        { key: "runs", width: "20%", align: "center" as const, header: "Прогонов", render: (row: RouteGridRow) => <Scale share={data.withProtocol > 0 ? row.runs / data.withProtocol : 0} /> },
        { key: "efficiency", width: "13%", align: "center" as const, header: <TermHint entry="simRouteEfficiency" />, render: (row: RouteGridRow) => <Value text={row.efficiency === null ? null : num(row.efficiency)} /> },
        { key: "cost", width: "13%", align: "center" as const, header: <TermHint entry="simRouteCost" />, render: (row: RouteGridRow) => <Value text={row.cost} /> },
        { key: "time", width: "12%", align: "center" as const, header: <TermHint entry="simRouteTime" />, render: (row: RouteGridRow) => <Value text={row.durationMs === null ? null : clock(row.durationMs)} /> },
      ]}
      rows={routeRows(data)}
      rowKey={(row) => row.key}
    />
  );
}

/** Строка таблицы «Потоки»: путь или хвост «Другие пути». */
type FlowGridRow = { key: string; path: FlowPath } | { key: "others"; others: NonNullable<FlowsView["others"]> };

/** «31 путь, каждый реже 2 %». */
function othersNote(others: NonNullable<FlowsView["others"]>): string {
  const paths = `${others.paths} ${pluralize(others.paths, "путь", "пути", "путей")}`;
  return others.paths > 1 ? `${paths}, каждый реже ${Math.floor(others.maxShare * 100) + 1} %` : paths;
}

/** Цепочка сцен пути; наведение на сцену — сколько прогонов шли тем же путём до неё. */
function Chain({ path, total }: { path: FlowPath; total: number }) {
  return (
    <span className="tb-sim-chain">
      {path.steps.map((step, i) => (
        <span key={i} className="tb-sim-chain">
          {i > 0 ? <span className="tb-sim-chain__sep" aria-hidden="true"><ChevronRight size={12} /></span> : null}
          <FloatingHint content={`Тем же путём до этой сцены — ${step.prefixRuns} ${pluralize(step.prefixRuns, "прогон", "прогона", "прогонов")} (${percentOfShare(total > 0 ? step.prefixRuns / total : 0)})`}>
            <Tag tone="neutral" variant="outline" size="s">{step.repeat > 1 ? `${step.title} ×${step.repeat}` : step.title}</Tag>
          </FloatingHint>
        </span>
      ))}
    </span>
  );
}

/** «Чем кончился»: маршрут, «Вне маршрутов» или исход. */
function EndTag({ end }: { end: FlowPath["end"] }) {
  if (end.kind === "route") return <Tag tone="info" variant="outline" size="s">{end.title}</Tag>;
  if (end.kind === "off") return <Tag tone="neutral" variant="outline" size="s">Вне маршрутов</Tag>;
  return <Tag tone={OUTCOME_TONE[end.outcome]} variant="outline" size="s">{end.label}</Tag>;
}

/** Таблица «Потоки» одного этапа. */
function FlowsGrid({ flows }: { flows: FlowsView }) {
  const rows: FlowGridRow[] = [
    ...flows.paths.map((path, i) => ({ key: `path:${i}`, path })),
    ...(flows.others ? [{ key: "others" as const, others: flows.others }] : []),
  ];
  const share = (runs: number) => (flows.runs > 0 ? runs / flows.runs : 0);
  return (
    <DataGrid
      className="tb-psy-grid"
      columns={[
        {
          key: "path", width: "62%", frozen: true, header: "Путь по сценам",
          render: (row: FlowGridRow) => ("path" in row
            ? <Chain path={row.path} total={flows.runs} />
            : <Labelled label="Другие пути" sub={othersNote(row.others)} />),
        },
        { key: "runs", width: "20%", align: "center" as const, header: "Прогонов", render: (row: FlowGridRow) => <Scale share={share("path" in row ? row.path.runs : row.others.runs)} /> },
        { key: "end", width: "18%", align: "center" as const, header: "Чем кончился", render: (row: FlowGridRow) => ("path" in row ? <EndTag end={row.path.end} /> : null) },
      ]}
      rows={rows}
      rowKey={(row) => row.key}
    />
  );
}

/** Подпись числа прогонов: «184 прогона». */
function runsWord(n: number): string {
  return `${n} ${pluralize(n, "прогон", "прогона", "прогонов")}`;
}

/**
 * Содержимое вкладки «Маршруты» по готовым данным.
 *
 * @param props - данные вкладки
 * @returns блоки «Маршруты» и «Потоки» или пустое состояние без протокола
 */
export function RoutesView({ data }: { data: SimulationRoutesView }) {
  const [stage, setStage] = useState("");
  if (data.withProtocol === 0) {
    return (
      <EmptyState
        title="Маршруты считаются по протоколу"
        description="У прогонов, загруженных из выгрузки LMS, протокола нет: какими путями шли, не известно."
      />
    );
  }
  const flows = data.flows[stage] ?? data.flows[""];
  return (
    <Stack gap={4}>
      {data.routes.length > 0 ? (
        <Card variant="outlined">
          <CardHeader
            title="Маршруты"
            subtitle={`Каким путём дошли до финала · ${runsWord(data.withProtocol)} с протоколом${data.withProtocol < data.runs ? ` из ${data.runs}` : ""}`}
          />
          <CardBody>
            <RoutesGrid data={data} />
          </CardBody>
        </Card>
      ) : null}
      <Card variant="outlined">
        <CardHeader
          title="Потоки"
          subtitle={`Самые частые пути по сценам от входа до конца прогона · ${runsWord(flows.runs)} с протоколом`}
          trail={data.stages.length > 0 ? (
            <Select
              size="s"
              aria-label="Этап"
              value={stage}
              onChange={(value: string) => setStage(value)}
              options={[{ value: "", label: "Все этапы" }, ...data.stages.map((s) => ({ value: s.id, label: s.title }))]}
            />
          ) : undefined}
        />
        <CardBody>
          {flows.paths.length === 0
            ? <Text variant="body-s" tone="muted">В этом этапе прогоны не бывали.</Text>
            : <FlowsGrid flows={flows} />}
        </CardBody>
      </Card>
    </Stack>
  );
}

/** Свойства вкладки. */
export interface RoutesTabProps {
  testId: string;
  questionId: string;
  /** Условия страницы с устройством разреза: `?a=b&device=…` или `""`. */
  query: string;
}

/**
 * Вкладка «Маршруты»: запрос открывается только с вкладкой.
 *
 * @param props - тест, вопрос и условия страницы
 * @returns состояние загрузки или блоки вкладки
 */
export function RoutesTab({ testId, questionId, query }: RoutesTabProps) {
  const url = `/api/analytics/tests/${testId}/questions/${questionId}/simulation/routes${query}`;
  const { data, isLoading } = useQuery<SimulationRoutesView>({ queryKey: [url] });
  if (isLoading || !data) return <LoadingState message="Считаем маршруты..." />;
  return <RoutesView data={data} />;
}
