/**
 * @module features/analytics/test/sim-map
 * @description Шаг П6 (PLAN_sim_trace_analytics.md, задача 4; эскизы 2.2 — 2.10): вкладка «Карта» страницы
 * вопроса-сценария — что делали участники на сцене.
 *
 * Над сценой — переключатель слоёв «Клики», «Движение», «Ввод», «Навигация», «Промахи» (П6-2), у «Навигации» —
 * «Траектории» (П6-13; клик линии открывает воспроизведение прогона с входа на сцену в новой вкладке), справа —
 * «Зоны сцены» и масштаб «Вписать» (Ctrl+0) и «Лупа» (Ctrl+1): лупа показывает сцену в натуральную величину с
 * прокруткой и мини-кадром. Слева — рейл «Этап → сцена → состояние» с числом прогонов, на слое
 * «Промахи» — прежний рейл карты промахов с числом промахов. Слой и состояние — в адресе страницы (`mapLayer`,
 * `mapState`).
 *
 * Данные слоёв, кроме «Промахов», считает сервер по следу последних 500 прогонов (`GET .../simulation/map`); промахи —
 * из данных «Сводки», по протоколу. Следа нет ни у одного прогона — пустое состояние с откуда пришли прогоны и
 * переходом на «Промахи» (2.10).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Scan, ZoomIn } from "lucide-react";

import { Button, Card, CardBody, CardHeader, EmptyState, IconButton, PageNav, Select, Stack, Switch, Tabs, Tag, Text } from "@skillum/ui-kit";

import { LoadingState } from "@/components/loading-state";
import { pluralize } from "@/lib/i18n";

import { percentOfShare } from "../format";
import { FloatingHint } from "./floating-hint";
import { clock, ConsoleBlock, HeatLayer, HeatLegend, InputBlock, NavBlock, PanoBlock } from "./sim-map-blocks";
import {
  arrowWidth, count, INPUT_FULL_SHARE, NAV_DRAW_MIN, VIA_LABEL,
  type MapDetailView, type MapTrackView, type SimulationMapView,
} from "./sim-map-view";
import { useAddressParam } from "./sim-address";
import { runReplayHref } from "../levels/analytics-routes";
import type { SimulationStatsView } from "./simulation-analytics";

/** Слои карты. */
const LAYERS = [
  { id: "clicks", label: "Клики" },
  { id: "move", label: "Движение" },
  { id: "input", label: "Ввод" },
  { id: "nav", label: "Навигация" },
  { id: "misses", label: "Промахи" },
] as const;
type Layer = (typeof LAYERS)[number]["id"];

/** Параметры адреса: слой и состояние карты. */
const LAYER_PARAM = "mapLayer";
const STATE_PARAM = "mapState";

/** Ширина кадра на экране: по ней SVG рисуется в пикселях, а толщина линии — в пунктах. */
function useWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** Условия страницы с параметром: `?a=b` + `name=value`. */
function withParam(query: string, name: string, value: string): string {
  if (value === "") return query;
  const params = new URLSearchParams(query);
  params.set(name, value);
  return `?${params.toString()}`;
}

const pct = (x: number, of: number) => `${(x / of) * 100}%`;

/** Свойства вкладки. */
export interface MapTabProps {
  testId: string;
  questionId: string;
  /** Условия страницы с устройством разреза. */
  query: string;
  /** Данные «Сводки»: слой «Промахи» строится по ним. */
  summary: SimulationStatsView;
}

/**
 * Вкладка «Карта».
 *
 * @param props - тест, вопрос, условия страницы и данные сводки
 * @returns карточка карты со слоями
 */
export function MapTab({ testId, questionId, query, summary }: MapTabProps) {
  const [layerParam, setLayer] = useAddressParam(LAYER_PARAM);
  const [stateParam, setStateParam] = useAddressParam(STATE_PARAM);
  const layer: Layer = LAYERS.some((l) => l.id === layerParam) ? (layerParam as Layer) : "clicks";
  const [zones, setZones] = useState(true);
  const [loupe, setLoupe] = useState(false);
  const [tracks, setTracks] = useState(false);

  // Ctrl+0 — вписать, Ctrl+1 — лупа: масштаб общий для всех слоёв.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.key !== "0" && e.key !== "1")) return;
      e.preventDefault();
      setLoupe(e.key === "1");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const url = `/api/analytics/tests/${testId}/questions/${questionId}/simulation/map${withParam(query, "state", stateParam)}`;
  const { data, isLoading } = useQuery<SimulationMapView>({ queryKey: [url], enabled: layer !== "misses" });

  const byTrace = data ? `по следу ${data.traced} ${pluralize(data.traced, "прогона", "прогонов", "прогонов")} из ${data.runs}${data.read < data.traced ? `, по ${data.read} последним` : ""}` : "";
  const hasConsole = (data?.detail?.input.consoles.length ?? 0) > 0;
  const lms = summary.runs - summary.withProtocol;
  const subtitle = layer === "misses"
    ? `Где кликали мимо действий экрана · по протоколу ${summary.withProtocol} ${pluralize(summary.withProtocol, "прогона", "прогонов", "прогонов")} из ${summary.runs}${lms > 0 ? `: у ${lms} из выгрузки LMS протокола нет` : ""}`
    : layer === "clicks" ? `Что делали участники на сцене · ${byTrace}`
    : layer === "move" ? `Где водили указателем · ${byTrace}`
    : layer === "input" ? (hasConsole ? `Что набирали и вставляли · ${byTrace} · на сцене консоль` : `В каком поле ошибаются · ${byTrace}`)
    : tracks ? `Как переходили между элементами сцены · траектории ${data?.detail?.nav.tracks.length ?? 0} последних прогонов`
    : `Как переходили между элементами сцены · ${byTrace}`;

  const toolbar = (
    <Stack direction="row" gap={4} align="center">
      <Stack grow gap={0}>
        <Tabs
          value={layer}
          onChange={(id: string) => setLayer(id === "clicks" ? "" : id)}
          hidePanel
          listAriaLabel="Слой карты"
          items={LAYERS.map((l) => ({ id: l.id, label: l.label }))}
        />
      </Stack>
      {layer === "nav" ? <Switch size="s" label="Траектории" checked={tracks} onChange={(e) => setTracks(e.target.checked)} /> : null}
      <Switch size="s" label="Зоны сцены" checked={zones} onChange={(e) => setZones(e.target.checked)} />
      <div className="ou-iconbtn-group" role="group" aria-label="Масштаб кадра">
        <IconButton variant="ghost" size="s" active={!loupe} aria-label="Вписать кадр · Ctrl+0" icon={<Scan size={16} />} onClick={() => setLoupe(false)} />
        <IconButton variant="ghost" size="s" active={loupe} aria-label="Лупа: кадр в натуральную величину · Ctrl+1" icon={<ZoomIn size={16} />} onClick={() => setLoupe(true)} />
      </div>
    </Stack>
  );

  let body: ReactNode;
  if (layer === "misses") body = <MissesLayer data={summary} loupe={loupe} />;
  else if (isLoading || !data) body = <LoadingState message="Строим карту..." />;
  else if (data.read === 0) body = <NoTrace data={data} onMisses={() => setLayer("misses")} />;
  else {
    body = (
      <div className="tb-miss-body">
        <PageNav
          orientation="vertical"
          variant="rail"
          aria-label="Сцены сценария"
          className="tb-sim-map-rail"
          value={data.detail?.key ?? ""}
          onChange={(id: string) => setStateParam(id)}
          items={data.states.map((s) => ({
            id: s.key,
            label: s.stateLabel ? (
              <Stack gap={0}>
                <span>{s.title}</span>
                <Text variant="body-xs" tone="muted">{s.stateLabel}</Text>
              </Stack>
            ) : s.title,
            count: s.runs,
            group: s.group,
          }))}
        />
        {data.detail ? (
          <StateView
            detail={data.detail}
            layer={layer}
            zones={zones}
            loupe={loupe}
            tracks={tracks}
            onTrack={(t) => window.open(`${runReplayHref(testId, questionId, t.run)}?at=${Math.round(t.at)}`, "_blank", "noopener")}
          />
        ) : null}
      </div>
    );
  }

  return (
    <Card variant="outlined">
      <CardHeader title="Карта" subtitle={subtitle} />
      <CardBody>
        <Stack gap={4}>
          {toolbar}
          {body}
        </Stack>
      </CardBody>
    </Card>
  );
}

/** 2.10: следа нет ни у одного прогона выборки — откуда пришли прогоны и что есть без следа. */
function NoTrace({ data, onMisses }: { data: SimulationMapView; onMisses: () => void }) {
  const parts = [
    data.noTrace.fromPackage > 0 ? `${data.noTrace.fromPackage} — из пакета, собранного до записи следа` : null,
    data.noTrace.fromLms > 0 ? `${data.noTrace.fromLms} — из выгрузки LMS` : null,
    data.noTrace.notRecorded > 0 ? `${data.noTrace.notRecorded} — в браузере, след не записан` : null,
    data.noTrace.expired > 0 ? `${data.noTrace.expired} — след удалён по сроку` : null,
  ].filter(Boolean);
  const description = `${data.runs} ${pluralize(data.runs, "прогон", "прогона", "прогонов")}${parts.length > 0 ? `: ${parts.join(", ")}.` : "."}${data.withProtocol > 0 ? ` Промахи есть по протоколу у ${data.withProtocol}.` : ""}`;
  return (
    <EmptyState
      title="Следа нет ни у одного прогона в выборке"
      description={description}
      actions={data.withProtocol > 0 ? <Button variant="secondary" size="s" onClick={onMisses}>Слой «Промахи»</Button> : undefined}
    />
  );
}

/** Свойства вида состояния. */
interface StateViewProps {
  detail: MapDetailView;
  layer: Exclude<Layer, "misses">;
  zones: boolean;
  loupe: boolean;
  tracks: boolean;
  /** Клик траектории: воспроизведение прогона с входа на эту сцену (П6-13). */
  onTrack?: (track: MapTrackView) => void;
}

/**
 * Сцена выбранного состояния со слоем и блоки под ней.
 *
 * @param props - состояние, слой и переключатели
 */
function StateView({ detail, layer, zones, loupe, tracks, onTrack }: StateViewProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const width = useWidth(frameRef);
  const { stage } = detail;
  const k = width > 0 ? width / stage.w : 0;
  const panos = layer === "clicks" || layer === "move" ? detail.scroll : [];
  const [trackCount, setTrackCount] = useState<"20" | "50">("20");
  const [trackOutcome, setTrackOutcome] = useState("");
  const [hover, setHover] = useState<string | null>(null);
  const shown = useMemo(
    () => detail.nav.tracks.filter((t) => trackOutcome === "" || t.outcome === trackOutcome).slice(0, Number(trackCount)),
    [detail.nav.tracks, trackOutcome, trackCount],
  );
  const outcomes = [...new Map(detail.nav.tracks.map((t) => [t.outcome, t.outcomeLabel])).entries()];
  const hovered = shown.find((t) => t.run === hover) ?? null;
  const byOutcome = [...shown.reduce((m, t) => m.set(t.outcomeLabel, (m.get(t.outcomeLabel) ?? 0) + 1), new Map<string, number>()).entries()]
    .sort((a, b) => b[1] - a[1]);
  const consoles = layer === "input" ? detail.input.consoles : [];

  const summary = layer === "clicks"
    ? `кликов на сцене ${count(detail.clicks.total)} · по зонам и полям ${percentOfShare(detail.clicks.onTargets)}, мимо ${percentOfShare(detail.clicks.total > 0 ? 1 - detail.clicks.onTargets : 0)} · серий кликов в одну точку — ${detail.clicks.seriesTotal}`
    : layer === "move"
      ? [
        detail.move.medianMs !== null ? `указатель провёл на сцене ${clock(detail.move.medianMs)}, медиана` : "движения не было",
        detail.move.top ? `${percentOfShare(detail.move.top.share)} времени — над ${detail.move.top.kind === "field" ? `полем «${detail.move.top.title}»` : `«${detail.move.top.title}»`}` : null,
        detail.move.runs < detail.runs ? `по ${detail.move.runs} ${pluralize(detail.move.runs, "прогону", "прогонам", "прогонам")} с движением указателя из ${detail.runs}` : null,
      ].filter(Boolean).join(" · ")
      : "";

  const frame = (
    <Frame
      detail={detail}
      layer={layer}
      zones={zones}
      loupe={loupe}
      tracks={tracks}
      frameRef={frameRef}
      k={k}
      shown={shown}
      hover={hover}
      onHover={setHover}
      onTrack={onTrack}
    />
  );

  return (
    <div className="tb-sim-map-stage">
      {layer === "nav" && tracks ? (
        <Stack direction="row" gap={2} align="center">
          <Select size="s" aria-label="Какие прогоны" value={trackCount} onChange={(v: string) => setTrackCount(v as "20" | "50")} options={[{ value: "20", label: "20 последних" }, { value: "50", label: "50 последних" }]} />
          <Select size="s" aria-label="Исход" value={trackOutcome} onChange={(v: string) => setTrackOutcome(v)} options={[{ value: "", label: "Все исходы" }, ...outcomes.map(([id, label]) => ({ value: id, label }))]} />
          {hovered ? <Text variant="body-s">{`${hovered.who} · ${hovered.outcomeLabel.toLowerCase()}${hovered.leftBy ? ` · ушёл по «${hovered.leftBy}»` : ""}`}</Text> : null}
        </Stack>
      ) : null}
      {panos.length > 0 ? (
        <div className="tb-sim-pano-row">
          <Stack gap={2} grow>
            {frame}
            <Text variant="body-xs" tone="muted">Клики внутри области переложены в координаты развёртки: строка, по которой кликнули, — одна и та же при любой прокрутке.</Text>
          </Stack>
          <PanoBlock panos={panos} layer={layer as "clicks" | "move"} windowSize={k > 0 ? stage.h * k : 432} />
        </div>
      ) : frame}
      {layer === "clicks" || layer === "move" ? <HeatLegend summary={summary} /> : null}
      {layer === "input" ? (
        <Stack gap={4}>
          {consoles.length > 0 ? <Text variant="body-xs" tone="muted">Клики вне консоли — пятнами, как на слое «Клики»; ввод в консоль на карту не ложится: он сведён в таблицы.</Text> : null}
          {detail.input.fields.length > 0 ? <InputBlock fields={detail.input.fields} /> : null}
          {consoles.map((c) => <ConsoleBlock key={c.id} console={c} sceneRuns={detail.nav.runs} />)}
          {detail.input.fields.length === 0 && consoles.length === 0 ? <EmptyState layout="inline" title="На сцене нет полей и консолей" /> : null}
        </Stack>
      ) : null}
      {layer === "nav" && tracks ? (
        <Stack direction="row" gap={4} align="center" wrap>
          <Text variant="body-xs">выбранный прогон — полной яркости</Text>
          <Text variant="body-xs" tone="muted">другие прогоны — бледнее</Text>
          <Text variant="body-xs" tone="muted">стрелки переходов приглушены</Text>
          <Stack grow gap={0}><span /></Stack>
          <Text variant="body-s" tone="muted">{`показано ${shown.length} ${pluralize(shown.length, "прогон", "прогона", "прогонов")}${byOutcome.length > 0 ? ` · ${byOutcome.map(([label, n]) => `«${label}» — ${n}`).join(", ")}` : ""}`}</Text>
        </Stack>
      ) : null}
      {layer === "nav" ? (
        detail.nav.transitions.length === 0 && detail.nav.order.scenario.length === 0
          ? <EmptyState layout="inline" title="На сцене нет элементов, между которыми переходят" />
          : <NavBlock nav={detail.nav} />
      ) : null}
    </div>
  );
}

/** Свойства кадра. */
interface FrameProps extends StateViewProps {
  frameRef: React.RefObject<HTMLDivElement | null>;
  /** Траектории, что показаны, и наведённая. */
  shown: MapTrackView[];
  hover: string | null;
  onHover: (run: string | null) => void;
  /** Пиксели экрана на пиксель сцены. */
  k: number;
}

/**
 * Кадр сцены со слоями; в лупе — в натуральную величину с прокруткой и мини-кадром.
 *
 * @param props - состояние, слой, переключатели и масштаб
 */
function Frame({ detail, layer, zones, loupe, tracks, frameRef, k, shown, hover, onHover, onTrack }: FrameProps) {
  const { stage } = detail;
  const viewRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState({ left: 0, top: 0, w: 1, h: 1 });
  const outlineTargets = detail.targets.filter((t) => t.kind !== "console");
  const showClicks = layer === "clicks" || (layer === "input" && detail.input.consoles.length > 0);
  const box = (b: { x: number; y: number; w: number; h: number }) => ({ left: pct(b.x, stage.w), top: pct(b.y, stage.h), width: pct(b.w, stage.w), height: pct(b.h, stage.h) });

  const scene = (
    <div
      ref={frameRef}
      className="tb-miss-map"
      style={{ aspectRatio: `${stage.w} / ${stage.h}`, ...(loupe ? { width: stage.w } : {}) }}
      data-testid="sim-map"
    >
      {detail.images.map((img, i) => (
        <img
          key={`${img.file}-${i}`}
          src={img.file}
          alt={i === 0 ? `Сцена «${detail.title}»${detail.stateLabel ? ` ${detail.stateLabel}` : ""}` : ""}
          className="tb-miss-map__layer"
          style={{
            ...box(img),
            ...(img.crop ? { clipPath: `inset(${(img.crop.top / img.h) * 100}% ${(img.crop.right / img.w) * 100}% ${(img.crop.bottom / img.h) * 100}% ${(img.crop.left / img.w) * 100}%)` } : {}),
          }}
        />
      ))}
      {showClicks ? <HeatLayer grid={detail.clicks.grid} /> : null}
      {layer === "move" ? <HeatLayer grid={detail.move.grid} /> : null}
      {layer === "input" ? detail.input.fields.filter((f) => f.checked).map((f) => {
        const share = f.runs > 0 ? f.wrongRuns / f.runs : 0;
        return (
          <FloatingHint
            key={f.id}
            className="tb-sim-map-fill"
            style={{ ...box(f), background: `color-mix(in oklab, var(--ou-neutral-0), var(--ou-error-default) ${Math.min(1, share / INPUT_FULL_SHARE) * 100}%)` }}
            content={`«${f.title}» · неверно у ${percentOfShare(share)} прогонов${f.topWrong ? ` · чаще всего «${f.topWrong}»` : ""}`}
          >
            <span />
          </FloatingHint>
        );
      }) : null}
      {layer === "input" ? detail.input.consoles.map((c) => (
        <span key={c.id} className="tb-sim-map-console" style={box(c)}>
          <Tag tone="neutral" size="s">{`${c.title} · ввод — в таблицах ниже`}</Tag>
        </span>
      )) : null}
      {zones && layer !== "input" ? outlineTargets.map((t) => (layer === "clicks" ? (
        <FloatingHint
          key={t.id}
          className="tb-sim-map-zone"
          style={box(t)}
          content={`${t.kind === "field" ? `Поле «${t.title}»` : `«${t.title}»`} · ${count(t.clicks)} ${pluralize(t.clicks, "клик", "клика", "кликов")} в ${t.runs} ${pluralize(t.runs, "прогоне", "прогонах", "прогонах")} · ${percentOfShare(detail.runs > 0 ? t.runs / detail.runs : 0)} прогонов этой сцены`}
        >
          <span />
        </FloatingHint>
      ) : <span key={t.id} className="tb-sim-map-zone" style={box(t)} />)) : null}
      {zones ? detail.scroll.map((p) => (
        <span key={p.id} className="tb-sim-map-zone tb-sim-map-zone--scroll" style={box(p.frame)} />
      )) : null}
      {layer === "clicks" ? detail.clicks.series.slice(0, 10).map((s, i) => (
        <span key={i} className="tb-sim-map-mark" style={{ left: pct(s.x, stage.w), top: pct(s.y, stage.h) }}>
          <Tag tone="warning" size="s">{`серия · ${s.runs} ${pluralize(s.runs, "прогон", "прогона", "прогонов")}`}</Tag>
        </span>
      )) : null}
      {layer === "nav" && k > 0 ? <NavLayer detail={detail} k={k} tracks={tracks} shown={shown} hover={hover} onHover={onHover} onTrack={onTrack} /> : null}
    </div>
  );

  if (!loupe) return scene;
  const first = detail.images[0];
  return (
    <div className="tb-sim-map-view">
      <div
        ref={viewRef}
        className="tb-sim-map-view tb-sim-map-view--loupe"
        onScroll={(e) => {
          const el = e.currentTarget;
          setView({ left: el.scrollLeft / stage.w, top: el.scrollTop / stage.h, w: el.clientWidth / stage.w, h: el.clientHeight / stage.h });
        }}
      >
        {scene}
      </div>
      <div className="tb-sim-map-mini" style={{ aspectRatio: `${stage.w} / ${stage.h}` }} aria-hidden="true">
        {first ? <img src={first.file} alt="" style={{ width: "100%", height: "100%", display: "block" }} /> : null}
        <span className="tb-sim-map-mini__view" style={{ left: `${view.left * 100}%`, top: `${view.top * 100}%`, width: `${Math.min(1, view.w) * 100}%`, height: `${Math.min(1, view.h) * 100}%` }} />
      </div>
    </div>
  );
}

/**
 * Слой «Навигация»: стрелки переходов цветом и рисунком способа, толщиной по доле прогонов сцены; номера обхода
 * большинства; клавиши сцены; с «Траекториями» — линии указателя последних прогонов поверх приглушённых стрелок.
 *
 * @param props - состояние, масштаб кадра и переключатель траекторий
 */
function NavLayer({ detail, k, tracks, shown, hover, onHover, onTrack }: { detail: MapDetailView; k: number; tracks: boolean; shown: MapTrackView[]; hover: string | null; onHover: (run: string | null) => void; onTrack?: (track: MapTrackView) => void }) {
  const { nav, stage } = detail;
  const share = (n: number) => (nav.runs > 0 ? n / nav.runs : 0);
  const drawn = nav.transitions.filter((t) => share(t.runs) >= NAV_DRAW_MIN);
  const centre = (id: string) => {
    const t = detail.targets.find((x) => x.id === id);
    return t ? { x: t.x + t.w / 2, y: t.y + t.h / 2 } : null;
  };

  return (
    <>
      <svg className={`tb-sim-map-svg tb-sim-act${tracks ? " is-dim" : ""}`} width={stage.w * k} height={stage.h * k} aria-hidden="true">
        <defs>
          {(["pointer", "tab", "arrows"] as const).flatMap((via) => ([2, 3, 4] as const).map((w) => (
            <marker key={`${via}${w}`} id={`tb-arrow-${via}-${w}`} className={`is-${via}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth={w + 2} markerHeight={w + 2} orient="auto-start-reverse" markerUnits="userSpaceOnUse">
              <path d="M0,0 L10,5 L0,10 z" />
            </marker>
          )))}
        </defs>
        {drawn.map((t) => {
          const w = arrowWidth(share(t.runs));
          return (
            <path
              key={`${t.from}>${t.to}>${t.via}`}
              className={`is-${t.via}`}
              d={`M${t.x1 * k},${t.y1 * k} L${t.x2 * k},${t.y2 * k}`}
              strokeWidth={`${w}pt`}
              markerEnd={`url(#tb-arrow-${t.via}-${w})`}
            />
          );
        })}
      </svg>
      {!tracks ? drawn.map((t) => (
        <FloatingHint
          key={`hit-${t.from}>${t.to}>${t.via}`}
          className="tb-sim-map-hit"
          style={{ left: ((t.x1 + t.x2) / 2) * k, top: ((t.y1 + t.y2) / 2) * k }}
          content={`«${t.fromTitle}» → «${t.toTitle}» · ${VIA_LABEL[t.via]} · ${t.runs} ${pluralize(t.runs, "прогон", "прогона", "прогонов")}, ${percentOfShare(share(t.runs))} прогонов сцены`}
        >
          <span />
        </FloatingHint>
      )) : null}
      {!tracks ? nav.order.majority.map((o, i) => {
        const c = centre(o.id);
        return c ? (
          <span key={o.id} className="tb-sim-map-mark" style={{ left: c.x * k, top: c.y * k }}>
            <Tag tone="info" size="s">{String(i + 1)}</Tag>
          </span>
        ) : null;
      }) : null}
      {!tracks && nav.keys.length > 0 ? (
        <span className="tb-sim-map-keys">
          {nav.keys.map((key) => (
            <Tag key={key.keys} tone="neutral" size="s">
              {[key.keys, percentOfShare(share(key.runs)), key.idleRuns !== null && key.idleRuns > 0 ? "действия нет" : null, key.earlyRuns !== null && key.earlyRuns > 0 ? `до заполнения ${percentOfShare(share(key.earlyRuns))}` : null].filter(Boolean).join(" · ")}
            </Tag>
          ))}
        </span>
      ) : null}
      {tracks ? (
        <>
          <svg className="tb-sim-map-svg" width={stage.w * k} height={stage.h * k}>
            {shown.map((t) => (
              <path
                key={t.run}
                className={`is-track${hover === t.run ? " is-hl" : ""}`}
                d={t.points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x * k},${y * k}`).join(" ")}
                onMouseEnter={() => onHover(t.run)}
                onMouseLeave={() => onHover(null)}
                onClick={() => onTrack?.(t)}
              />
            ))}
          </svg>
        </>
      ) : null}
    </>
  );
}

type MissState = SimulationStatsView["missMap"][number];

/**
 * Слой «Промахи» (2.7): прежняя карта промахов по протоколу — рейл состояний с числом промахов и точки поверх того
 * состояния сцены, что было на экране в момент промаха.
 *
 * @param props - данные «Сводки» и масштаб
 */
function MissesLayer({ data, loupe }: { data: SimulationStatsView; loupe: boolean }) {
  const [stateKey, setStateKey] = useState<string | null>(null);
  const map: MissState | null = useMemo(() => {
    const chosen = data.missMap.find((s) => s.stateKey === stateKey);
    if (chosen) return chosen;
    return [...data.missMap].sort((a, b) => b.points.length - a.points.length)[0] ?? null;
  }, [data, stateKey]);
  const total = map ? map.points.length : 0;
  const all = data.missMap.reduce((sum, s) => sum + s.points.length, 0);
  if (!map || all === 0) {
    return <Text variant="body-s" tone="muted">{data.withProtocol === 0 ? "Протоколов нет: прогоны загружены из выгрузки LMS." : "Промахов не было."}</Text>;
  }
  const scene = (
    <div className="tb-miss-map" style={{ aspectRatio: `${map.stage.w} / ${map.stage.h}`, ...(loupe ? { width: map.stage.w } : {}) }} data-testid="sim-miss-map">
      {map.layers.map((layer, index) => (
        <img
          key={`${layer.file}-${index}`}
          src={layer.file}
          alt={index === 0 ? `Сцена «${map.title}»${map.stateLabel ? ` ${map.stateLabel}` : ""}` : ""}
          className="tb-miss-map__layer"
          style={{
            left: pct(layer.x, map.stage.w), top: pct(layer.y, map.stage.h), width: pct(layer.w, map.stage.w), height: pct(layer.h, map.stage.h),
            ...(layer.crop ? { clipPath: `inset(${(layer.crop.top / layer.h) * 100}% ${(layer.crop.right / layer.w) * 100}% ${(layer.crop.bottom / layer.h) * 100}% ${(layer.crop.left / layer.w) * 100}%)` } : {}),
          }}
        />
      ))}
      {map.points.map(([x, y], index) => (
        <span key={index} className="tb-miss-dot" style={{ left: pct(x, map.stage.w), top: pct(y, map.stage.h) }} />
      ))}
    </div>
  );
  return (
    <Stack gap={3}>
      <div className="tb-miss-body">
        <PageNav
          orientation="vertical"
          variant="rail"
          aria-label="Сцены сценария"
          className="tb-sim-map-rail"
          value={map.stateKey}
          onChange={(id: string) => setStateKey(id)}
          items={data.missMap.map((state) => {
            const onPath = data.scenes.find((s) => s.id === state.sceneId)?.onPath ?? true;
            return {
              id: state.stateKey,
              label: state.stateLabel ? (
                <Stack gap={0}>
                  <span>{state.title}</span>
                  <Text variant="body-xs" tone="muted">{state.stateLabel}</Text>
                </Stack>
              ) : state.title,
              count: state.points.length > 0 ? state.points.length : "нет",
              group: [state.device ?? null, onPath ? "Основной путь" : "Вне основного пути"].filter(Boolean).join(" · "),
            };
          })}
          data-testid="sim-miss-rail"
        />
        <div className="tb-sim-map-stage">{loupe ? <div className="tb-sim-map-view tb-sim-map-view--loupe">{scene}</div> : scene}</div>
      </div>
      <Text variant="body-s" tone="muted">{`промахов на сцене ${count(total)}`}</Text>
    </Stack>
  );
}
