/**
 * @module features/sim-replay/replay-page
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 6; П6-9; cards 2.13 — 2.18): the replay of one run of a
 * scenario question from the analytics — a full-screen page of its own browser tab, without the author's shell, as the
 * scenario editor and the debug player are.
 *
 * The user comes from the «Прогоны» tab of the question page, from «Детали попытки» or from a trajectory of the map
 * («Траектории», with `?at=` — the moment the run entered the scene), watches the run and closes the tab to go back.
 * The page reads the run by its key (`GET /api/analytics/tests/:testId/questions/:questionId/simulation/runs/:runKey`):
 * the summary as the «Прогоны» list shows it, the protocol, the scenario at the version of the passage and the trace.
 * The header names the scenario, the participant, the time and the device, and carries the outcome, the route and the
 * metrics; the rest is the shared {@link ReplayView}.
 */
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { MonitorPlay } from "lucide-react";

import { EmptyState, Tag, Text } from "@skillum/ui-kit";

import type { SimResult } from "@shared/sim/contract";
import type { ReadTrace } from "@shared/sim/trace-read";
import type { ScenarioInput } from "@shared/sim/upgrade";

import { LoadingState } from "@/components/loading-state";
import { ANALYTICS_RUN_ROUTE } from "@/features/analytics/levels/analytics-routes";
import { num } from "@/features/analytics/test/psychometrics-format";
import { RunOutcomeTag, type RunRowView } from "@/features/analytics/test/sim-runs";

import { ReplayView } from "./replay-view";

/** The answer of `GET .../simulation/runs/:runKey`. */
export interface RunReplayResponse {
  run: RunRowView;
  /** The question's prompt. */
  title: string;
  scenario: ScenarioInput;
  answer: SimResult;
  trace: ReadTrace | null;
}

/** «24.12.2026 14:05». */
function when(at: string | null): string | null {
  if (!at) return null;
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "");
}

/** A path parameter as it was written: wouter may hand it over encoded. */
function decoded(value: string | undefined): string {
  if (!value) return "";
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The moment to start from: `?at=` in milliseconds. */
function initialAt(): number {
  const raw = Number(new URLSearchParams(window.location.search).get("at"));
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

/**
 * The header of the replay: the run and its result.
 *
 * @param p - The answer of the server.
 */
function ReplayHeader({ data }: { data: RunReplayResponse }) {
  const { run, scenario, answer } = data;
  const variant = scenario.variants.find((v) => v.id === answer.device);
  const device = variant ? `${variant.title} ${variant.screen.w} × ${variant.screen.h}` : run.device;
  const subtitle = [scenario.meta?.title || data.title, run.who, when(run.at), device].filter(Boolean).join(" · ");
  const metrics = [
    ...(run.route === null ? ["маршрут не распознан"] : []),
    ...(run.efficiency !== null ? [`эффективность ${num(run.efficiency)}`] : []),
    ...(run.lostness !== null ? [`потерянность ${num(run.lostness)}`] : []),
  ].join(" · ");
  return (
    <>
      <div className="ou-stack ou-stack--row ou-stack--gap-3 ou-stack--ai-center tb-simreplay__heading">
        <MonitorPlay size={20} aria-hidden="true" />
        <div className="ou-stack ou-stack--gap-0 tb-simreplay__title">
          <h1 className="ou-text ou-text--heading-s">Воспроизведение прогона</h1>
          <Text variant="body-s" tone="muted">{subtitle}</Text>
        </div>
      </div>
      <div className="ou-stack ou-stack--row ou-stack--gap-2 ou-stack--ai-center">
        <RunOutcomeTag run={run} />
        {run.route ? (
          <Tag tone="info" variant="outline" size="s">{run.route.kind === "route" ? run.route.title : "вне маршрутов"}</Tag>
        ) : null}
        {metrics ? <Text variant="body-s" tone="muted">{metrics}</Text> : null}
      </div>
    </>
  );
}

/**
 * The page.
 *
 * @returns The replay, or what keeps it from showing.
 */
export default function ReplayPage() {
  const [, params] = useRoute<{ testId: string; questionId: string; runKey: string }>(ANALYTICS_RUN_ROUTE);
  const testId = decoded(params?.testId);
  const questionId = decoded(params?.questionId);
  const runKey = decoded(params?.runKey);
  const url = `/api/analytics/tests/${encodeURIComponent(testId)}/questions/${encodeURIComponent(questionId)}/simulation/runs/${encodeURIComponent(runKey)}`;
  const { data, isLoading, isError } = useQuery<RunReplayResponse>({ queryKey: [url], enabled: runKey !== "", retry: false });

  useEffect(() => {
    document.title = data ? `Воспроизведение прогона · ${data.scenario.meta?.title || data.title}` : "Воспроизведение прогона";
  }, [data]);

  if (isLoading) return <div className="tb-simreplay"><LoadingState message="Открываем прогон..." /></div>;
  if (isError || !data) {
    return (
      <div className="tb-simreplay">
        <EmptyState
          title="Прогон не открылся"
          description="Его нет среди прохождений этого теста, или у вас нет доступа к аналитике теста."
        />
      </div>
    );
  }
  return (
    <ReplayView
      scenario={data.scenario}
      answer={data.answer}
      trace={data.trace}
      traceState={data.run.trace}
      awayCount={data.run.distractions?.awayCount}
      initialAt={initialAt()}
      header={<ReplayHeader data={data} />}
    />
  );
}
