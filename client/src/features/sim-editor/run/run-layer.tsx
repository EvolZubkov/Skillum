/**
 * @module features/sim-editor/run/run-layer
 * @description The author's test run over the editor window (PLAN_sim_e5_run.md, task 3; cards 11.2 `run` and
 * 11.3 `run-done` of `docs/specs/sim-scenario/editor-screens.md`).
 *
 * The participant's own player (`shared/sim/player`) plays the window's document as it is now, unsaved (Э5-1), on
 * the left; the protocol of the run stands on the right in the words of `shared/sim/protocol-rows` (Э5-4), with the
 * tiles «время», «промахов», «подсказок» under it. The header carries «К редактированию» — the only way back to the
 * editor, since Esc belongs to the player (Э5-13) — the start point «С начала» / «С выбранной сцены: …» (Э5-12),
 * «Показать зоны» and «Начать заново». When the run ends the player shows no dialog of its own: the result card
 * «Прогон завершён» stands over the protocol instead (Э5-6).
 *
 * Step 10 (card 18.12): from the first series of scrolling in the protocol until the run ends, the note «Серия
 * прокрутки — одно действие» stands over the protocol — what closes a series and what it costs.
 *
 * Nothing of the run reaches the scenario, the database or the analytics: the protocol leaves the window only as
 * the Excel file of «Выгрузить протокол в Excel», built by the server from the same rows (Э5-8).
 *
 * «Запись маршрута» (stage Э8; card 11.6) is the same layer with `record`: the header says what is recorded, carries
 * «Остановить запись» and «Отменить запись» instead of «К редактированию», the run starts from the start, and the
 * protocol goes to the window on stop, where its actions become the milestones of the route. Over the protocol stands
 * the card of the recording — the route, «вех N» so far and the rules of the recording — and the rows carry «веха N» or
 * «шаг» (finding 8 of the Э8 acceptance). An ordinary run of a device with one route marks «веха N» on the milestones
 * of that route it passed, and the result card says how many (card 19.50).
 *
 * Step П6 (PLAN_sim_trace_analytics.md, П6-10; card 11.8 `run-replay`): the run is recorded as a participant's run is
 * (`shared/sim/trace`), but the chunks stay in the window's memory (`features/sim-replay/memory-trace`) and are never
 * sent; «Воспроизвести» in the result puts the replay view of the analytics over the layer, «Закрыть воспроизведение»
 * and Esc return to the result. «Начать заново», another start and closing the layer forget the trace. A recording
 * of a route records no trace.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { Banner, Button, Card, DataGrid, IconButton, Select, Switch, Tag, Text, type DataGridColumn } from "@skillum/ui-kit";
import type { Scenario, SimEvent, SimResult } from "@shared/sim/contract";
import { mountPlayer, type MountedPlayer } from "@shared/sim/player";
import { attributeWrites, protocolRows, protocolTime, scrollSeriesNote, withWriteRows } from "@shared/sim/protocol-rows";
import { isRunAction } from "@shared/sim/run-protocol";
import { playable } from "@shared/sim/variant";
import { Icon } from "../window/icons";
import { RunResult, type RunDrafts, type ShowOptimum } from "./run-result";
import { useRunFacts } from "./use-run-facts";
import { withContextRows, type RunRow } from "./context-rows";
import { recordTags, routeMarks } from "./record";
import { ReplayView } from "../../sim-replay/replay-view";
import { memoryTrace, readMemoryTrace } from "../../sim-replay/memory-trace";
import type { ReadTrace } from "@shared/sim/trace-read";

/** Where the run starts: the scenario's start, or the scene selected in the window before the run. */
export type RunStart = "start" | "scene";

/** Props of {@link RunLayer}. */
export interface RunLayerProps {
  /** The window's document as it is now. */
  scenario: Scenario;
  /** The device played. */
  device: string;
  /** The scene selected in the window before the run; absent — only «С начала» is offered. */
  scene?: string;
  /** Where to start first. */
  start: RunStart;
  /** URL of a media or font file. */
  mediaUrl: (file: string) => string;
  /** «К редактированию». */
  onBack: () => void;
  /** «Выгрузить протокол в Excel»: the events and the result so far. */
  /** «Выгрузить протокол в Excel»; `startScene` — the run started «from the selected scene». */
  onExport: (events: readonly SimEvent[], result: SimResult, startScene?: string) => void;
  /** «Запись маршрута» (card 11.6): the route recorded and what stop and cancel do. */
  record?: { title: string; onStop: (events: readonly SimEvent[]) => void };
  /** «Показать оптимум на карте» in the result (card 11.4). */
  optimum?: ShowOptimum;
  /** The drafts of an import the result names (task Р19, card 19.50). */
  drafts?: RunDrafts | null;
}

/** Whether an event counts in «действий N»: the rule is shared with the debug player of a test. */
export { isRunAction };

/**
 * The run layer.
 *
 * @param p - The scenario, the device, the start and the ways out.
 * @returns The layer.
 */
export function RunLayer(p: RunLayerProps) {
  const view = useMemo(() => playable(p.scenario, p.device), [p.scenario, p.device]);
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<MountedPlayer | null>(null);
  const [start, setStart] = useState<RunStart>(p.scene && !p.record ? p.start : "start");
  const [zones, setZones] = useState(false);
  const zonesRef = useRef(zones);
  zonesRef.current = zones;
  // Every «Начать заново» and every change of the start point mounts a fresh player.
  const [round, setRound] = useState(0);
  const [events, setEvents] = useState<readonly SimEvent[]>([]);
  const [result, setResult] = useState<SimResult | null>(null);
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  // Step П6 (П6-10): the trace of the run lives in the window's memory while the result is open; a new run forgets it.
  const trace = useRef(memoryTrace());
  const [replay, setReplay] = useState<{ trace: ReadTrace | null } | null>(null);

  useEffect(() => {
    const root = host.current;
    if (!root) return undefined;
    setEvents([]);
    setResult(null);
    setReplay(null);
    setStartedAt(Date.now());
    trace.current.clear();
    const mounted = mountPlayer(root, {
      scenario: p.scenario,
      device: p.device,
      mediaUrl: p.mediaUrl,
      startScene: start === "scene" ? p.scene : undefined,
      showZones: zonesRef.current,
      resultDialog: false,
      caption: "Задание",
      onProtocol: (e) => setEvents(e.slice()),
      onFinish: (r) => setResult(r),
      ...(p.record ? {} : { trace: trace.current.options }),
    });
    player.current = mounted;
    // The player owns the keyboard (card 11.2): the focus goes into it, not to the button just pressed.
    root.querySelector<HTMLElement>(".tbsim")?.setAttribute("tabindex", "-1");
    root.querySelector<HTMLElement>(".tbsim")?.focus();
    return () => {
      mounted.destroy();
      player.current = null;
      trace.current.clear();
    };
    // The document and the device do not change while the layer is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, start]);

  useEffect(() => {
    if (result) return undefined;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [result]);

  const facts = useRunFacts(p.scenario, result);
  const variant = p.scenario.variants.find((v) => v.id === p.device);
  const marks = useMemo(() => (p.record && variant ? recordTags(events, variant) : null), [p.record, variant, events]);
  // The milestones of the one route of the device the run passed (card 19.50): «веха N» and «Вехи: N из M».
  const route = useMemo(() => (!p.record && variant ? routeMarks(events, variant) : null), [p.record, variant, events]);
  const rows = useMemo(() => {
    const base = withContextRows(events, protocolRows(events, view), view);
    // A recording marks what becomes a milestone and what is only a step; a refusal and a miss keep their own marks.
    const tags = marks ?? route?.tags ?? null;
    const marked = tags ? base.map((r, i): RunRow => (tags.has(i) ? { ...r, tag: tags.get(i) } : r)) : base;
    // The attributes a line wrote follow its row (card 17.22): they are not in the protocol, a replay finds them.
    return withWriteRows<RunRow>(marked, attributeWrites(events, view, start === "scene" ? p.scene : undefined), view);
  }, [events, view, marks, route, start, p.scene]);
  const recorded = marks ? [...marks.values()].filter((m) => m.tone === "accent").length : 0;
  const actions = events.filter(isRunAction).length;
  const misses = events.filter((e) => e.type === "miss").length;
  const hints = events.filter((e) => e.type === "hint").length;
  // «Серия прокрутки — одно действие» (card 18.12): with the first series in the protocol, it explains the row just
  // written; a scenario without scrolling never shows it. The result takes its place when the run ends.
  const scrolled = !result && events.some((e) => e.type === "scroll");
  const elapsed = result ? result.durationMs : now - startedAt;
  const sceneTitle = p.scene ? view.scenes.find((s) => s.id === p.scene)?.title ?? p.scene : null;

  const columns: DataGridColumn<RunRow & { i: number }>[] = [
    { key: "time", header: "Время", width: "64px", align: "center", render: (r) => r.time },
    {
      key: "action",
      header: "Действие",
      render: (r) => (
        <span className="ou-stack ou-stack--row ou-stack--wrap ou-stack--ai-center ou-stack--gap-1">
          <span>{r.action}</span>
          {r.tag && <Tag size="s" tone={r.tag.tone}>{r.tag.text}</Tag>}
        </span>
      ),
    },
    { key: "via", header: "Способ", width: "112px", render: (r) => r.via },
    { key: "cost", header: "Цена", width: "64px", align: "center", render: (r) => r.cost },
  ];

  return (
    <div className="tb-simed-run" role="region" aria-label="Тестовый прогон">
      <header className="tb-simed-run__bar">
        {p.record ? (
          <>
            <Button variant="ghost" size="s" leadingIcon={<Icon name="x" size={14} />} onClick={p.onBack}>Отменить запись</Button>
            <Button
              variant="primary"
              size="s"
              leadingIcon={<Icon name="square" size={14} />}
              onClick={() => p.record!.onStop(player.current?.run?.result()?.events ?? events)}
            >
              Остановить запись
            </Button>
          </>
        ) : <Button variant="ghost" size="s" leadingIcon={<Icon name="arrow-left" size={14} />} onClick={p.onBack}>К редактированию</Button>}
        <div className="tb-simed-run__title">
          <h1 className="ou-text ou-text--heading-s">{p.record ? `Запись маршрута «${p.record.title}»` : "Тестовый прогон"}</h1>
          <Text variant="body-s" tone="muted">
            {`${p.scenario.meta.title}${variant ? ` · ${variant.title} ${variant.screen.w} × ${variant.screen.h}` : ""}`}
          </Text>
        </div>
        {p.record && <Tag size="s" tone="error">идёт запись</Tag>}
        {!p.record && <span className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
          <Text variant="body-s">Начать</Text>
          <Select<RunStart>
            aria-label="Откуда начать"
            size="s"
            options={[
              { value: "start", label: "С начала" },
              ...(sceneTitle ? [{ value: "scene" as const, label: `С выбранной сцены: ${sceneTitle}` }] : []),
            ]}
            value={start}
            onChange={(v) => setStart(v)}
          />
        </span>}
        <Switch
          size="s"
          label="Показать зоны"
          checked={zones}
          onChange={(e) => {
            setZones(e.target.checked);
            player.current?.setShowZones(e.target.checked);
          }}
        />
        <Button variant="secondary" leadingIcon={<Icon name="rotate-ccw" />} onClick={() => setRound((n) => n + 1)}>Начать заново</Button>
      </header>
      <div className="tb-simed-run__body">
        <section className="tb-simed-run__center">
          <div className="tb-simed-run__player" ref={host} />
        </section>
        <aside className="tb-simed-run__right" aria-label="Протокол прогона">
          {result && (
            <RunResult
              result={result}
              scenario={view}
              facts={facts}
              optimum={p.optimum}
              drafts={p.drafts}
              milestones={route}
              onReplay={p.record ? undefined : () => {
                const run = result;
                void readMemoryTrace(run.startedAt, trace.current.chunks()).then((read) => setReplay({ trace: read }));
              }}
            />
          )}
          {p.record && !result && (
            <Card variant="outlined" size="sm" className="tb-simed-run__result">
              <div className="ou-card__header">
                <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
                  <h2 className="ou-text ou-text--heading-s">{`Маршрут «${p.record.title}»`}</h2>
                  <span className="tb-simed-run__grow" />
                  <Tag tone="accent">{`вех ${recorded}`}</Tag>
                </div>
              </div>
              <div className="ou-card__body">
                <div className="ou-stack ou-stack--gap-2">
                  <dl className="tb-simed-kv">
                    <dt>Записывается</dt><dd>каждое принятое действие — веха, по порядку</dd>
                    <dt>Не вехи</dt><dd>раскрытие и закрытие меню, промахи</dd>
                    <dt>Вехи до записи</dt><dd>остаются, записанные добавляются</dd>
                  </dl>
                  <Text variant="caption" tone="muted">После остановки маршрут открывается на карте: лишние вехи и стрелки — например, между полями, которые заполняются в любом порядке, — снимаются там</Text>
                </div>
              </div>
            </Card>
          )}
          {scrolled && (
            <Banner
              tone="info"
              size="sm"
              role="note"
              icon={<Icon name="arrow-down-up" size={16} />}
              title="Серия прокрутки — одно действие"
              description={scrollSeriesNote(view.settings.costs)}
            />
          )}
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
            <h2 className="ou-text ou-text--heading-s">Протокол</h2>
            <span className="tb-simed-run__grow" />
            <Text variant="body-s" tone="muted">{`действий ${actions}`}</Text>
            <IconButton
              icon={<FileSpreadsheet />}
              aria-label="Выгрузить протокол в Excel"
              title="Выгрузить протокол в Excel"
              size="m"
              onClick={() => {
                const r = player.current?.run?.result();
                if (r) p.onExport(r.events, r, start === "scene" ? p.scene : undefined);
              }}
            />
          </div>
          <DataGrid<RunRow & { i: number }>
            className="tb-simed-run__protocol"
            columns={columns}
            rows={rows.map((r, i) => ({ ...r, i }))}
            rowKey={(r) => String(r.i)}
          />
          <div className="ou-lgrid ou-lgrid--cols-3 ou-lgrid--gap-1">
            <div className="ou-kpi"><div className="ou-kpi__head">время</div><div className="ou-kpi__value">{protocolTime(elapsed)}</div></div>
            <div className="ou-kpi"><div className="ou-kpi__head">промахов</div><div className="ou-kpi__value">{String(misses)}</div></div>
            <div className="ou-kpi"><div className="ou-kpi__head">подсказок</div><div className="ou-kpi__value">{String(hints)}</div></div>
          </div>
        </aside>
      </div>
      {replay && result ? (
        <ReplayView
          scenario={p.scenario}
          answer={result}
          trace={replay.trace}
          traceState={replay.trace?.truncated ? "truncated" : replay.trace ? "recorded" : "none"}
          startScene={start === "scene" ? p.scene : undefined}
          mediaUrl={p.mediaUrl}
          onClose={() => setReplay(null)}
          header={(
            <>
              <Button variant="ghost" size="s" leadingIcon={<Icon name="x" size={14} />} onClick={() => setReplay(null)}>Закрыть воспроизведение</Button>
              <div className="tb-simed-run__title">
                <h1 className="ou-text ou-text--heading-s">Воспроизведение прогона</h1>
                <Text variant="body-s" tone="muted">
                  {`Тестовый прогон ${protocolTime(result.durationMs)} · ${p.scenario.meta.title}${variant ? ` · ${variant.title} ${variant.screen.w} × ${variant.screen.h}` : ""}`}
                </Text>
              </div>
            </>
          )}
        />
      ) : null}
    </div>
  );
}
