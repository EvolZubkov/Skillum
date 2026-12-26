/**
 * @module features/sim-replay/replay-view
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 6; П6-9, П6-13, П6-19; cards 2.13 — 2.18): the replay of one
 * run of a «Сценарий в ИС» — one view for the three places that show a run (the analytics page of its own browser tab,
 * the result of the editor's «Тестовый прогон», the debug player). The host puts its header over it.
 *
 * The screen fits the window and does not scroll itself: the task in one line, the scene area, the control panel
 * pinned under it; the protocol scrolls in its own column on the right.
 *
 * - The scene is the participant's player in its replay view, driven to the moment by the protocol
 *   ({@link createReplayDriver}). Over it, in scene pixels, scaled with it: the pointer, the trail of the last two
 *   seconds, the click rings (from the trace), the focus path (from the protocol, П6-13) and, without a trace, the
 *   outline of the current action. The pointer and the click ring never get smaller than legible.
 * - The time bar carries the marks of the protocol (an action, a miss, a hint, leaving the tab, leaving the route) and
 *   the part of a cut trace where movement was not written. «Пропускать паузы» shows an idle of over 3 s as one
 *   second; the bar and the clock follow the time shown.
 * - «Вписать» (Ctrl+0) and «Лупа» (Ctrl+1): the loupe shows the frame at its own size, keeps the pointer in sight while
 *   playing — a scroll of the participant's own hand stops that until the next «Воспроизвести» — and shows the mini
 *   frame in the corner, a click on which brings the place into view.
 * - The protocol rows are those of «Тестовый прогон» (`shared/sim/run-protocol`); the current row is highlighted, a
 *   click on a row brings the replay to it. The row where the run left its route says so.
 * - Without a trace the replay goes by the protocol and says so with a banner; a cut trace and leaving the route have
 *   theirs. Keys: Space — play or pause, ← and → — the previous and the next event, Home — to the start; over a host,
 *   Esc closes the layer.
 * - The switches «Пропускать паузы», «Траектория» and «Путь фокуса» are remembered in the browser.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MousePointer2, Pause, Play, Scan, SkipBack, SkipForward, ZoomIn } from "lucide-react";

import { Banner, DataGrid, IconButton, Switch, Tabs, Tag, Text, type DataGridColumn } from "@skillum/ui-kit";

import type { SimEvent, SimResult } from "@shared/sim/contract";
import { offRoute, mainPathScenes } from "@shared/sim/analysis";
import { focusPathAt, focusTargetBox } from "@shared/sim/nav-read";
import type { MountedPlayer } from "@shared/sim/player";
import { buildTimeline, nextStep, overlayAt, pauseSkip, prevStep, rowAt, type TimelineMark } from "@shared/sim/replay-timeline";
import { isRunAction, runRows } from "@shared/sim/run-protocol";
import type { RunRow } from "@shared/sim/context-rows";
import type { ReadTrace } from "@shared/sim/trace-read";
import type { ScenarioInput } from "@shared/sim/upgrade";
import { playable, type PlayableScenario } from "@shared/sim/variant";

import { clock } from "@/features/analytics/test/sim-map-blocks";
import { pluralize } from "@/lib/i18n";

import { createReplayDriver, type ReplayDriver } from "./replay-driver";

/** What is known of the run's trace (П6-7). */
export type ReplayTraceState = "recorded" | "truncated" | "expired" | "missing" | "none";

/** Props of {@link ReplayView}. */
export interface ReplayViewProps {
  /** The scenario at the version the run was played on. */
  scenario: ScenarioInput;
  /** The stored answer of the run. */
  answer: SimResult;
  /** The trace; `null` — the replay goes by the protocol. */
  trace: ReadTrace | null;
  /** What is known of the trace: says why there is none. */
  traceState: ReplayTraceState;
  /** Times the participant left the tab, from the trace's signs; shown in the protocol's heading. */
  awayCount?: number;
  /** The host's header: the run, the outcome, the way back. */
  header: ReactNode;
  /** Where to start, ms since the run's start (`?at=`, a trajectory of the map). */
  initialAt?: number;
  /** The scene the run started from, when not the scenario's start (the editor's run «С выбранной сцены»). */
  startScene?: string;
  /** URL of a media or font file; absent — the stored address itself (a media-library address). */
  mediaUrl?: (file: string) => string;
  /** A layer over a host (the editor, the debug player): Esc closes it. */
  onClose?: () => void;
}

/** Speeds of the replay. */
const SPEEDS = ["1", "2", "4", "8"] as const;
/** The inset of the pressed keys from the corner of the frame, px (`--ou-space-3`). */
const KEYS_INSET_PX = 12;
type Speed = (typeof SPEEDS)[number];

/** The switches remembered in the browser. */
interface ReplayPrefs {
  skip: boolean;
  trail: boolean;
  focus: boolean;
}
const PREFS_KEY = "tb.simReplay.prefs";
const PREFS_DEFAULT: ReplayPrefs = { skip: true, trail: true, focus: false };

function readPrefs(): ReplayPrefs {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "null") as Partial<ReplayPrefs> | null;
    return {
      skip: typeof raw?.skip === "boolean" ? raw.skip : PREFS_DEFAULT.skip,
      trail: typeof raw?.trail === "boolean" ? raw.trail : PREFS_DEFAULT.trail,
      focus: typeof raw?.focus === "boolean" ? raw.focus : PREFS_DEFAULT.focus,
    };
  } catch {
    return PREFS_DEFAULT;
  }
}

/** The switches of the replay, kept in `localStorage`. */
function usePrefs(): [ReplayPrefs, (patch: Partial<ReplayPrefs>) => void] {
  const [prefs, setPrefs] = useState<ReplayPrefs>(readPrefs);
  const update = useCallback((patch: Partial<ReplayPrefs>) => {
    setPrefs((p) => {
      const next = { ...p, ...patch };
      try {
        window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        // A browser that keeps nothing keeps the switches for the tab only.
      }
      return next;
    });
  }, []);
  return [prefs, update];
}

/** Legend of the marks of the time bar. */
const MARK_LEGEND: Array<{ kind: TimelineMark["kind"]; label: string }> = [
  { kind: "act", label: "действие" },
  { kind: "miss", label: "промах или ошибка" },
  { kind: "hint", label: "подсказка" },
  { kind: "away", label: "ушёл со вкладки" },
  { kind: "off", label: "сошёл с маршрута" },
];

/** The device view of the run; `null` — the scenario cannot be played on it. */
function viewOf(scenario: ScenarioInput, device: string | undefined): PlayableScenario | null {
  try {
    return playable(scenario, device);
  } catch {
    return null;
  }
}

/** «ушёл со вкладки 3 раза». */
function awayWords(n: number): string {
  return n === 1 ? "ушёл со вкладки" : `ушёл со вкладки ${n} ${pluralize(n, "раз", "раза", "раз")}`;
}

/** Row of the protocol grid. */
type Row = RunRow & { i: number; off: boolean };

/**
 * The replay view.
 *
 * @param p - The scenario, the run, its trace and the host's header.
 * @returns The view.
 */
export function ReplayView(p: ReplayViewProps) {
  const device = typeof p.answer.device === "string" ? p.answer.device : undefined;
  const events: readonly SimEvent[] = useMemo(() => (Array.isArray(p.answer.events) ? p.answer.events : []), [p.answer]);
  const view = useMemo(() => viewOf(p.scenario, device), [p.scenario, device]);
  const off = useMemo(() => {
    try {
      return offRoute(p.scenario, p.answer);
    } catch {
      return null;
    }
  }, [p.scenario, p.answer]);
  const timeline = useMemo(
    () => buildTimeline(events, p.trace, typeof p.answer.durationMs === "number" ? p.answer.durationMs : 0, off),
    [events, p.trace, p.answer.durationMs, off],
  );
  const [prefs, setPrefs] = usePrefs();
  const skip = useMemo(() => pauseSkip(timeline, prefs.skip), [timeline, prefs.skip]);
  const duration = timeline.durationMs;

  const [t, setT] = useState(() => Math.min(Math.max(0, p.initialAt ?? 0), duration));
  const tRef = useRef(t);
  tRef.current = t;
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>("1");
  const [zoom, setZoom] = useState<"fit" | "actual">("fit");
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const [following, setFollowing] = useState(true);

  const host = useRef<HTMLDivElement>(null);
  const stageBox = useRef<HTMLDivElement>(null);
  const driver = useRef<ReplayDriver | null>(null);
  const [player, setPlayer] = useState<MountedPlayer | null>(null);
  // The scale and the scroll of the frame change outside React: a tick redraws what lies over it.
  const [, setLayout] = useState(0);
  const relayout = useCallback(() => setLayout((n) => n + 1), []);

  useEffect(() => {
    const root = host.current;
    if (!root) return undefined;
    const d = createReplayDriver(root, {
      scenario: p.scenario,
      answer: p.answer,
      zoom: () => zoomRef.current,
      onMount: setPlayer,
      startScene: p.startScene,
      mediaUrl: p.mediaUrl,
    });
    driver.current = d;
    d.seek(tRef.current);
    // The player fits the scene once the container has its size.
    const settle = setTimeout(relayout, 0);
    const Observer = typeof ResizeObserver === "undefined" ? null : ResizeObserver;
    const observer = Observer ? new Observer(() => { d.refit(); relayout(); }) : null;
    observer?.observe(root);
    return () => {
      clearTimeout(settle);
      observer?.disconnect();
      d.destroy();
      driver.current = null;
    };
    // The run, its start and its media do not change while the view is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.scenario, p.answer, relayout]);

  useEffect(() => {
    driver.current?.seek(t);
  }, [t]);

  useEffect(() => {
    driver.current?.refit();
    relayout();
  }, [zoom, relayout]);

  // Playing: the time shown runs at the speed; with «Пропускать паузы» an idle passes in a second.
  useEffect(() => {
    if (!playing) return undefined;
    let last = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const dt = (now - last) * Number(speed);
      last = now;
      const shown = Math.min(skip.shownMs, skip.toShown(tRef.current) + dt);
      const next = skip.toReal(shown);
      setT(next);
      if (shown >= skip.shownMs) {
        setPlaying(false);
        return;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, skip]);

  const seek = useCallback((to: number) => setT(Math.min(Math.max(0, to), duration)), [duration]);
  const play = useCallback(() => {
    if (tRef.current >= duration) setT(0);
    setFollowing(true);
    setPlaying(true);
  }, [duration]);
  const toggle = useCallback(() => (playing ? setPlaying(false) : play()), [playing, play]);
  const back = useCallback(() => {
    const to = prevStep(timeline, tRef.current);
    seek(to ?? 0);
  }, [timeline, seek]);
  const forward = useCallback(() => {
    const to = nextStep(timeline, tRef.current);
    if (to !== null) seek(to);
  }, [timeline, seek]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const control = target?.closest?.("button, input, select, textarea, [role='tab'], [role='switch']");
      if ((e.ctrlKey || e.metaKey) && (e.key === "0" || e.key === "1")) {
        e.preventDefault();
        setZoom(e.key === "0" ? "fit" : "actual");
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape" && p.onClose) {
        e.preventDefault();
        p.onClose();
      } else if (e.key === " " && !control) {
        e.preventDefault();
        toggle();
      } else if (e.key === "ArrowLeft" && !control) {
        e.preventDefault();
        back();
      } else if (e.key === "ArrowRight" && !control) {
        e.preventDefault();
        forward();
      } else if (e.key === "Home" && !control) {
        e.preventDefault();
        setPlaying(false);
        seek(0);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [toggle, back, forward, seek, p.onClose]);

  // ── What is drawn at the moment ──
  const row = rowAt(events, t);
  const traced = p.trace !== null;
  const overlay = p.trace ? overlayAt(p.trace, t) : null;
  const path = useMemo(() => (view ? focusPathAt(events, row, p.startScene ?? view.start) : null), [events, row, view, p.startScene]);
  const scene = view && path?.scene ? view.scenes.find((s) => s.id === path.scene) ?? null : null;
  const scale = player?.scale?.() ?? 1;
  const stage = player?.run?.stage() ?? { w: 1920, h: 1200 };

  // Without a trace: the outline of the action just taken.
  const action = useMemo(() => {
    if (traced || !scene) return null;
    for (let i = row; i >= 0; i -= 1) {
      const e = events[i];
      if (t - e.t > 1500) return null;
      if (e.type === "enter") return null;
      if (e.type === "action" || e.type === "blocked") return focusTargetBox(scene, `zone:${e.id}`);
      if (e.type === "value") return focusTargetBox(scene, `field:${e.field}`);
    }
    return null;
  }, [traced, scene, row, events, t]);

  // The loupe keeps the pointer in sight while playing, until the participant's own scroll.
  const viewport = player?.viewport ?? null;
  useEffect(() => {
    if (!viewport) return undefined;
    const stop = () => setFollowing(false);
    viewport.addEventListener("wheel", stop, { passive: true });
    viewport.addEventListener("pointerdown", stop);
    viewport.addEventListener("scroll", relayout, { passive: true });
    return () => {
      viewport.removeEventListener("wheel", stop);
      viewport.removeEventListener("pointerdown", stop);
      viewport.removeEventListener("scroll", relayout);
    };
  }, [viewport, relayout]);
  const pointer = overlay?.pointer ?? null;
  // The pressed keys lie in the bottom-left corner of the frame, not of the stage around it: the frame is centred and
  // letterboxed. Read on every render; a resize, a zoom and the loupe's scroll render again (`relayout`).
  const keysAt = (() => {
    const st = stageBox.current;
    const frame = viewport?.querySelector<HTMLElement>(".tbsim__frame");
    if (!st || !frame) return undefined;
    const sr = st.getBoundingClientRect();
    const fr = frame.getBoundingClientRect();
    return { left: Math.max(fr.left - sr.left, 0) + KEYS_INSET_PX, bottom: Math.max(sr.bottom - fr.bottom, 0) + KEYS_INSET_PX };
  })();
  useEffect(() => {
    if (zoom !== "actual" || !playing || !following || !viewport || !pointer) return;
    const frame = viewport.querySelector<HTMLElement>(".tbsim__frame");
    if (!frame) return;
    const fr = frame.getBoundingClientRect();
    const vr = viewport.getBoundingClientRect();
    const x = fr.left - vr.left + viewport.scrollLeft + pointer.x * scale;
    const y = fr.top - vr.top + viewport.scrollTop + pointer.y * scale;
    const margin = 80;
    if (x < viewport.scrollLeft + margin || x > viewport.scrollLeft + viewport.clientWidth - margin) viewport.scrollLeft = x - viewport.clientWidth / 2;
    if (y < viewport.scrollTop + margin || y > viewport.scrollTop + viewport.clientHeight - margin) viewport.scrollTop = y - viewport.clientHeight / 2;
  }, [zoom, playing, following, viewport, pointer, scale]);

  // ── Protocol ──
  const rows: Row[] = useMemo(() => {
    if (!view) return [];
    const base = runRows(events, view);
    let offAt = off ? base.findIndex((r) => r.t === off.t && r.via !== "") : -1;
    if (off && offAt < 0) offAt = base.findIndex((r) => r.t >= off.t);
    return base.map((r, i) => ({ ...r, i, off: i === offAt }));
  }, [events, view, off]);
  const current = useMemo(() => {
    let at = -1;
    for (let i = 0; i < rows.length && rows[i].t <= t; i += 1) at = i;
    return at;
  }, [rows, t]);
  const protocolRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tr = protocolRef.current?.querySelector<HTMLElement>("tbody tr.is-selected");
    tr?.scrollIntoView?.({ block: "nearest" });
  }, [current]);
  const actions = events.filter(isRunAction).length;
  const misses = events.filter((e) => e.type === "miss").length;
  const refusals = events.filter((e) => e.type === "blocked").length;
  const tally = [
    `действий ${actions}`,
    ...(misses > 0 ? [`промахов ${misses}`] : []),
    ...(refusals > 0 ? [`отказов ${refusals}`] : []),
    ...((p.awayCount ?? 0) > 0 ? [awayWords(p.awayCount!)] : []),
  ].join(" · ");
  const stageTitle = scene?.stage ? view?.stages.find((s) => s.id === scene.stage)?.title ?? scene.stage : null;
  const offMain = useMemo(() => (view && scene ? !mainPathScenes(view).includes(scene.id) : false), [view, scene]);

  const columns: DataGridColumn<Row>[] = [
    { key: "time", header: "Время", width: "16%", align: "center", render: (r) => r.time },
    {
      key: "action",
      header: "Действие",
      width: "52%",
      render: (r) => (
        <span className="tb-simreplay__act">
          {r.action}
          {r.tag ? <> <Tag size="s" tone={r.tag.tone}>{r.tag.text}</Tag></> : null}
          {r.off ? <span className="ou-grid__cell-sub">сошёл с маршрута</span> : null}
        </span>
      ),
    },
    { key: "via", header: "Способ", width: "20%", render: (r) => r.via },
    { key: "cost", header: "Цена", width: "12%", align: "center", render: (r) => r.cost },
  ];

  // ── Banners ──
  const offRow = rows.find((r) => r.off) ?? null;
  const banners: ReactNode[] = [];
  if (!traced) {
    const tail = `Видны сцены и ${actions} ${pluralize(actions, "действие", "действия", "действий")} протокола, движения указателя и клавиш нет.`;
    banners.push(
      <Banner
        key="protocol"
        tone="info"
        variant="subtle"
        size="sm"
        title={p.traceState === "expired" ? "След удалён по сроку хранения теста" : "Следа у прогона нет — воспроизведение по протоколу"}
        description={tail}
      />,
    );
  } else if (timeline.cutAt !== null) {
    banners.push(
      <Banner
        key="cut"
        tone="warning"
        variant="subtle"
        size="sm"
        title={`След обрезан на ${clock(timeline.cutAt)} из ${clock(duration)}`}
        description="Сверх 2 МБ движение указателя не записывалось: дальше — клики, клавиши и значения полей без траектории."
      />,
    );
  }
  if (off) {
    banners.push(
      <Banner
        key="off"
        tone="info"
        variant="subtle"
        size="sm"
        title={`С ${clock(off.t)} — не по маршруту «${off.route.title}»`}
        description={`До этого места прогон шёл по нему${offRow ? `: дальше — ${offRow.action}` : ""}.`}
      />,
    );
  }

  const shownNow = skip.toShown(t);
  const pct = (real: number) => `${skip.shownMs > 0 ? (skip.toShown(real) / skip.shownMs) * 100 : 0}%`;
  const legend = MARK_LEGEND.filter((l) => l.kind !== "off" || off !== null);

  const keys = overlay?.keys.length ? overlay.keys : !traced && path?.key ? path.key.split("+") : [];
  const cursorSize = Math.max(stage.w * 0.015, 20 / scale);
  const ringSize = Math.max(stage.w * 0.016, 16 / scale);

  const layer = player?.overlay ? createPortal(
    <>
      {prefs.trail && overlay && overlay.trail.length > 1 ? (
        <svg className="tb-simreplay-trail" viewBox={`0 0 ${stage.w} ${stage.h}`} preserveAspectRatio="none" aria-hidden="true">
          <polyline points={overlay.trail.map((q) => `${q.x},${q.y}`).join(" ")} />
        </svg>
      ) : null}
      {prefs.focus && scene && path ? <FocusPath scene={scene} path={path} stage={stage} scale={scale} /> : null}
      {action ? <span className="tb-simreplay-action" style={{ left: action.x, top: action.y, width: action.w, height: action.h }} /> : null}
      {overlay?.clicks.map((c, i) => (
        <span key={`${c.x}:${c.y}:${i}`} className="tb-simreplay-ripple" style={{ left: c.x, top: c.y, width: ringSize, height: ringSize, opacity: 1 - c.age }} />
      ))}
      {pointer ? (
        <span className="tb-simreplay-cursor" style={{ left: pointer.x, top: pointer.y }} data-testid="replay-cursor">
          <MousePointer2 width={cursorSize} height={cursorSize} aria-hidden="true" />
        </span>
      ) : null}
    </>,
    player.overlay,
  ) : null;

  return (
    <div className="tb-simreplay" role="region" aria-label="Воспроизведение прогона">
      <header className="tb-simreplay__bar">{p.header}</header>
      <div className="tb-simreplay__body">
        <section className="tb-simreplay__center">
          {banners}
          <div className="ou-stack ou-stack--row ou-stack--gap-4 ou-stack--ai-center">
            <span className="tb-simreplay__task" title={view?.meta.task ?? ""}>
              <Text variant="body-s">{view?.meta.task ?? ""}</Text>
            </span>
            <Tag tone="info" size="s">воспроизведение</Tag>
          </div>
          <div className="tb-simreplay__stage" ref={stageBox}>
            <div className="tb-simreplay__player" ref={host} />
            {zoom === "actual" && viewport ? <MiniFrame viewport={viewport} /> : null}
            {zoom === "actual" && following && playing ? (
              <span className="tb-simreplay__follow"><Tag tone="info" size="s">Следит за указателем</Tag></span>
            ) : null}
            {keys.length > 0 ? (
              <span className="tb-simreplay-keys" style={keysAt} aria-label="Нажатые клавиши">
                {keys.map((k, i) => <Tag key={`${k}${i}`} tone="neutral" variant="outline" size="s">{k}</Tag>)}
              </span>
            ) : null}
          </div>
          {layer}
          <div className="tb-simreplay__controls">
            <TimeBar
              timeline={timeline}
              pct={pct}
              now={t}
              shownNow={shownNow}
              shownMs={skip.shownMs}
              onSeek={(shown) => seek(skip.toReal(shown))}
            />
            <div className="ou-stack ou-stack--row ou-stack--gap-4 ou-stack--ai-center ou-stack--wrap">
              {legend.map((l) => (
                <span key={l.kind} className="ou-stack ou-stack--row ou-stack--gap-1 ou-stack--ai-center">
                  <span className={`tb-simreplay-tl__key tb-simreplay-tl__mark--${l.kind}`} />
                  <Text variant="body-xs" tone="muted">{l.label}</Text>
                </span>
              ))}
              {timeline.cutAt !== null ? (
                <span className="ou-stack ou-stack--row ou-stack--gap-1 ou-stack--ai-center">
                  <span className="tb-simreplay-tl__key tb-simreplay-tl__key--cut" />
                  <Text variant="body-xs" tone="muted">движение не записано</Text>
                </span>
              ) : null}
            </div>
            <div className="ou-stack ou-stack--row ou-stack--gap-3 ou-stack--ai-center ou-stack--wrap">
              <IconButton variant="ghost" size="s" icon={<SkipBack size={16} />} aria-label="Предыдущее событие" title="Предыдущее событие" onClick={back} />
              <IconButton
                variant="primary"
                size="m"
                icon={playing ? <Pause size={16} /> : <Play size={16} />}
                aria-label={playing ? "Пауза" : "Воспроизвести"}
                title={playing ? "Пауза" : "Воспроизвести"}
                onClick={toggle}
              />
              <IconButton variant="ghost" size="s" icon={<SkipForward size={16} />} aria-label="Следующее событие" title="Следующее событие" onClick={forward} />
              <Text variant="body-s" weight="semibold">{`${clock(t)} / ${clock(duration)}`}</Text>
              <span className="tb-simreplay__grow" />
              <Tabs
                variant="segment"
                size="s"
                hidePanel
                listAriaLabel="Скорость"
                value={speed}
                onChange={(id: string) => setSpeed(id as Speed)}
                items={SPEEDS.map((s) => ({ id: s, label: `${s}×` }))}
              />
              <div className="ou-iconbtn-group" role="group" aria-label="Масштаб кадра">
                <IconButton variant="ghost" size="s" active={zoom === "fit"} aria-pressed={zoom === "fit"} aria-label="Вписать кадр · Ctrl+0" title="Вписать кадр · Ctrl+0" icon={<Scan size={16} />} onClick={() => setZoom("fit")} />
                <IconButton variant="ghost" size="s" active={zoom === "actual"} aria-pressed={zoom === "actual"} aria-label="Лупа: кадр в натуральную величину · Ctrl+1" title="Лупа: кадр в натуральную величину · Ctrl+1" icon={<ZoomIn size={16} />} onClick={() => setZoom("actual")} />
              </div>
              <Switch size="s" label="Пропускать паузы" checked={prefs.skip} onChange={(e) => setPrefs({ skip: e.target.checked })} />
              {traced ? <Switch size="s" label="Траектория" checked={prefs.trail} onChange={(e) => setPrefs({ trail: e.target.checked })} /> : null}
              <Switch size="s" label="Путь фокуса" checked={prefs.focus} onChange={(e) => setPrefs({ focus: e.target.checked })} />
            </div>
          </div>
        </section>
        <aside className="tb-simreplay__right" aria-label="Протокол прогона">
          <div className="ou-stack ou-stack--row ou-stack--gap-2 ou-stack--ai-center">
            <h2 className="ou-text ou-text--heading-s">Протокол</h2>
            <span className="tb-simreplay__grow" />
            <Text variant="body-s" tone="muted">{tally}</Text>
          </div>
          <div className="tb-simreplay__protocol" ref={protocolRef}>
            <DataGrid<Row>
              columns={columns}
              rows={rows}
              rowKey={(r) => String(r.i)}
              onRowClick={(r) => seek(r.t)}
              rowProps={(r) => (r.i === current ? { className: "is-selected", "aria-current": "true" } : {})}
            />
          </div>
          {scene ? (
            <div className="ou-stack ou-stack--row ou-stack--gap-2 ou-stack--ai-center">
              <Text variant="body-s">{`Сцена: ${scene.title ?? scene.id}`}</Text>
              <span className="tb-simreplay__grow" />
              <Text variant="body-s" tone="muted">{stageTitle ? `этап «${stageTitle}»` : offMain ? "вне основного пути" : ""}</Text>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

/** Props of {@link TimeBar}. */
interface TimeBarProps {
  timeline: ReturnType<typeof buildTimeline>;
  pct: (real: number) => string;
  now: number;
  shownNow: number;
  shownMs: number;
  onSeek: (shown: number) => void;
}

/**
 * The time bar: the marks of the protocol, the cut part, the thumb; a press or a drag moves the replay.
 *
 * @param p - The timeline and the time shown.
 */
function TimeBar(p: TimeBarProps) {
  const ref = useRef<HTMLDivElement>(null);
  const at = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return;
    p.onSeek(Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * p.shownMs);
  };
  return (
    <div
      ref={ref}
      className="tb-simreplay-tl"
      role="slider"
      tabIndex={0}
      aria-label="Время прогона"
      aria-valuemin={0}
      aria-valuemax={Math.round(p.timeline.durationMs / 1000)}
      aria-valuenow={Math.round(p.now / 1000)}
      aria-valuetext={clock(p.now)}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        at(e.clientX);
      }}
      onPointerMove={(e) => {
        if (e.buttons & 1) at(e.clientX);
      }}
    >
      <span className="tb-simreplay-tl__track">
        <span className="tb-simreplay-tl__fill" style={{ width: `${p.shownMs > 0 ? (p.shownNow / p.shownMs) * 100 : 0}%` }} />
        {p.timeline.cutAt !== null ? (
          <span className="tb-simreplay-tl__cut" style={{ left: p.pct(p.timeline.cutAt) }} title="Движение указателя не записано" />
        ) : null}
      </span>
      {p.timeline.marks.map((m, i) => (
        <span key={`${m.kind}${m.t}${i}`} className={`tb-simreplay-tl__mark tb-simreplay-tl__mark--${m.kind}`} style={{ left: p.pct(m.t) }} />
      ))}
      <span className="tb-simreplay-tl__thumb" style={{ left: `${p.shownMs > 0 ? (p.shownNow / p.shownMs) * 100 : 0}%` }} />
    </div>
  );
}

/**
 * The focus path on the scene (П6-13): the numbers of the visited fields and the keyboard moves between them.
 *
 * @param p - The scene, the path, the stage and the scale of the frame.
 */
function FocusPath({ scene, path, stage, scale }: {
  scene: PlayableScenario["scenes"][number];
  path: NonNullable<ReturnType<typeof focusPathAt>>;
  stage: { w: number; h: number };
  scale: number;
}) {
  const boxes = new Map(path.visits.map((v) => [v.target, focusTargetBox(scene, v.target)]));
  const edge = (target: string) => {
    const b = boxes.get(target) ?? focusTargetBox(scene, target);
    return b ? { x: b.x, y: b.y + b.h / 2 } : null;
  };
  const bend = 40 / Math.max(scale, 0.1);
  const head = 16 / Math.max(scale, 0.1);
  return (
    <>
      <svg className="tb-simreplay-path" viewBox={`0 0 ${stage.w} ${stage.h}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          {(["tab", "arrows"] as const).map((via) => (
            <marker key={via} id={`tb-simreplay-head-${via}`} className={`is-${via}`} viewBox="0 0 10 10" refX="3" refY="5"
              markerWidth={head} markerHeight={head} markerUnits="userSpaceOnUse" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" />
            </marker>
          ))}
        </defs>
        {path.moves.map((m, i) => {
          const a = edge(m.from);
          const b = edge(m.to);
          if (!a || !b) return null;
          return (
            <path
              key={`${m.from}>${m.to}${i}`}
              className={`is-${m.via}`}
              d={`M ${a.x} ${a.y} C ${a.x - bend} ${a.y}, ${b.x - bend} ${b.y}, ${b.x} ${b.y}`}
              markerEnd={`url(#tb-simreplay-head-${m.via})`}
            />
          );
        })}
      </svg>
      {path.visits.map((v) => {
        const b = boxes.get(v.target);
        if (!b) return null;
        return (
          <span key={v.target} className="tb-simreplay-step" style={{ left: b.x - 4 / scale, top: b.y + b.h / 2, transform: `translate(-100%, -50%) scale(${1 / scale})` }}>
            <Tag tone="accent" size="s">{String(v.n)}</Tag>
          </span>
        );
      })}
    </>
  );
}

/**
 * The mini frame of the loupe: the whole scene with the part in view; a click brings the place into view.
 *
 * @param p - The scrolling area of the frame.
 */
function MiniFrame({ viewport }: { viewport: HTMLElement }) {
  const frame = viewport.querySelector<HTMLElement>(".tbsim__frame");
  const img = viewport.querySelector<HTMLImageElement>(".tbsim__canvas img");
  if (!frame) return null;
  const fw = frame.offsetWidth || 1;
  const fh = frame.offsetHeight || 1;
  const width = 180;
  const k = width / fw;
  const fr = frame.getBoundingClientRect();
  const vr = viewport.getBoundingClientRect();
  const fx = fr.left - vr.left + viewport.scrollLeft;
  const fy = fr.top - vr.top + viewport.scrollTop;
  const view = {
    left: Math.max(0, viewport.scrollLeft - fx) * k,
    top: Math.max(0, viewport.scrollTop - fy) * k,
    width: Math.min(fw, viewport.clientWidth) * k,
    height: Math.min(fh, viewport.clientHeight) * k,
  };
  return (
    <button
      type="button"
      className="tb-simreplay__mini"
      style={{ height: fh * k }}
      title="Весь кадр: клик — перейти к месту"
      aria-label="Весь кадр: клик — перейти к месту"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const x = (e.clientX - r.left) / k;
        const y = (e.clientY - r.top) / k;
        viewport.scrollLeft = fx + x - viewport.clientWidth / 2;
        viewport.scrollTop = fy + y - viewport.clientHeight / 2;
      }}
    >
      {img ? <img src={img.src} alt="" /> : null}
      <span className="tb-simreplay__mini-view" style={view} />
    </button>
  );
}
