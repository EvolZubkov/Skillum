/**
 * @module features/sim-editor/map/map-view
 * @description The map of a device in place of the canvas (stage Э8, PLAN_sim_e8_map.md, task 2; cards 10.2, 10.5 –
 * 10.8, 10.28, 10.29; decisions 81, 115, 116, Э8-3 – Э8-5): the cards of the scenes laid out as a process diagram,
 * the lines of the routes in their colours, the start and the end on the cards.
 *
 * A route selected in the tree (or the one picked last) is drawn alone, otherwise every route the layers of the map do
 * not hide (card 10.13). «Подсветить оптимум» makes the optimum route stand out and fades the other routes and the
 * scenes off its path (card 10.10). A click on
 * a card selects the scene, on a line — the milestone that makes it; a double click on a card opens its second level.
 * The point on the right edge of the selected card starts the arrow of a new transition: released on another card it
 * asks the window which route and which action (cards 10.9, 10.22). The end of a selected line drags too: released on
 * another card it asks the window for the action of the new pair, which the milestone moves to (card 10.7, discrepancy 1
 * of the Э8 plan). Esc drops the arrow.
 *
 * After the import of a recording a card names its drafts, «заготовок N» (task Р19, card 19.52).
 *
 * The tools of the map stand on the toolbar of the window (finding 6 of the Э8 acceptance, owner decision 2026-10-17):
 * the map gives its scale through {@link MapViewHandle} and `onScale`; the legend is a card over the map, bottom left.
 * The minimap (card 10.11, PLAN_sim_minimap.md) is a card bottom right, in both views: the scenes as blocks and the
 * frame of the visible area; it moves the view, never the scale. While it is shown the legend narrows to keep clear of
 * it (point 8 of the plan).
 *
 * The «Переходы» view (decision 126, addendum 2026-12-14; cards 10.31–10.37) puts the cards on the same places and
 * draws the transitions of the reactions instead of the routes: one neutral line per pair of scenes, an arrow per
 * direction, dashed when every transition of the pair is under a condition, in «Иначе» or delayed; the cards count
 * «входов N · выходов M» and mark the dead ends and unreachable scenes of the checks. A selected scene fades what it is
 * not linked with (card 10.32), a click on a line selects the pair (card 10.33). The filter hides transitions, never
 * the counters (card 10.35). Lines are the curves of the route lines, not the right angles of the wireframe.
 *
 * The map draws, it does not edit: every change goes through the callbacks.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Text } from "@skillum/ui-kit";
import type { Scenario, Variant } from "@shared/sim/contract";
import { routeLines } from "../document/route-edit";
import { shownRoutes } from "./layers";
import type { Selection } from "../document/selection";
import { routeColor } from "../tree/tree-model";
import { sceneSize } from "../canvas/scene-canvas";
import { Icon } from "../window/icons";
import { Minimap } from "./minimap-view";
import { minimapOnTop } from "./minimap";
import { layoutMap, sceneFinishes } from "./map-layout";
import { deviceTransitions } from "@shared/sim/transitions";
import {
  cardFacts, cardTexts, DEAD_END_TIP, filterTransitions, lineKey, transitionLines, UNREACHABLE_TIP,
} from "./transition-view";

/** The size of a card and of the grid of the map, in map pixels. */
export const CARD_W = 200;
const THUMB_H = 125;
export const CARD_H = THUMB_H + 30;
const COL_W = 280;
const ROW_H = 210;
const MARGIN = 48;
/** Room right of a card for the finale mark. */
const FINAL_W = 40;
/** The line of the counters under the title of a card in the «Переходы» view. */
const META_H = 22;

/** A transition being laid: the arrow from a card to another while the window asks about it. */
export interface PendingLink {
  from: string;
  to: string;
}

/** The tip of «заготовок N» on a card (card 19.52). */
const DRAFTS_TIP = "Заготовки из записи: проверьте";

/** Props of {@link MapView}. */
export interface MapViewProps {
  scenario: Scenario;
  device: Variant;
  selection: Selection | null;
  /** The route drawn alone; `null` — every route the layers do not hide. */
  route: string | null;
  /** The routes the layers of the map hide (card 10.13). */
  off?: string[];
  /** «Подсветить оптимум» (card 10.10): the optimum route stands out, other routes and scenes off its path fade. */
  optimum?: { route: string; scenes: string[] } | null;
  /** The arrow waiting for the route and the action. */
  pending: PendingLink | null;
  onSelect: (sel: Selection) => void;
  /** A double click on a card: its second level (card 10.14). */
  onOpenScene: (scene: string) => void;
  /** An arrow released on another card, at a point of the window. */
  onLink: (from: string, to: string, at: { x: number; y: number }) => void;
  /** The arrow of a new transition is being drawn from a scene; `null` — it is released or cancelled. */
  onLinkDrag?: (from: string | null) => void;
  /** The end of a selected line released on another card: the milestone of the transition is to lead there (card 10.7). */
  onRelink?: (route: string, milestone: string, from: string, to: string, at: { x: number; y: number }) => void;
  /** The scale of the map changed: the toolbar shows it. */
  onScale?: (scale: number) => void;
  /** The «Переходы» view (cards 10.31–10.37) and the conditions its filter hides; absent — «Маршруты». */
  transitions?: { hidden: string[] } | null;
  /** The selected line is hidden by the filter: the selection is to drop (card 10.35). */
  onClearSelection?: () => void;
  /** A row over the map: the strip «Скрыто:» of the filter (card 10.36). */
  above?: ReactNode;
  /** The minimap is shown (card 10.11); absent — it is not. */
  minimap?: boolean;
  /** The drafts of an import on each scene (task Р19, card 19.52): «заготовок N» on the card. */
  drafts?: ReadonlyMap<string, number>;
}

/** The scale of the map, driven from the toolbar of the window. */
export interface MapViewHandle {
  /** Fit the whole map into its field. */
  fit: () => void;
  /** One step in (`1`) or out (`-1`). */
  zoom: (dir: 1 | -1) => void;
  /** A scale picked in the list. */
  zoomTo: (scale: number) => void;
}

/** The limits of the scale of the map and one step of «−» and «+». */
const MIN_SCALE = 0.2;
const MAX_SCALE = 2;
const ZOOM_STEP = 1.25;

/** A line as drawn: its route, milestone, ends and its offset among parallel lines. */
interface DrawnLine {
  route: string;
  milestone: string;
  color: string;
  from: string;
  to: string;
  offset: number;
}

/**
 * The scene thumbnail of a card: the visible elements of the scene, scaled into the card.
 *
 * @param p - The scenario, the device and the scene.
 * @returns The thumbnail.
 */
function Thumb({ scenario, device, scene }: { scenario: Scenario; device: Variant; scene: string }) {
  const sc = device.scenes.find((x) => x.id === scene);
  const size = sceneSize(scenario, device.id);
  const k = Math.min(CARD_W / size.w, THUMB_H / size.h);
  return (
    <div className="tb-simed-mapcard__thumb" aria-hidden="true">
      <div style={{ position: "absolute", left: (CARD_W - size.w * k) / 2, top: (THUMB_H - size.h * k) / 2, width: size.w, height: size.h, transform: `scale(${k})`, transformOrigin: "0 0" }}>
        {(sc?.elements ?? []).filter((el) => !el.hidden).map((el) => {
          const media = scenario.media.find((m) => m.id === el.media);
          if (!media) return null;
          return <img key={el.id} src={media.file} alt="" draggable={false} style={{ position: "absolute", left: el.x, top: el.y, width: el.w ?? media.w, height: el.h ?? media.h }} />;
        })}
      </div>
    </div>
  );
}

/**
 * The path of a line between two cards: from the right edge of the source to the left edge of the target, a curve
 * going around when the target stands left of the source.
 *
 * @param a - The top left corner of the source card.
 * @param b - The top left corner of the target card.
 * @param off - The offset of the line among the parallel ones.
 * @param h - The height of the cards.
 * @returns The SVG path.
 */
function linePath(a: { x: number; y: number }, b: { x: number; y: number }, off: number, h = CARD_H): string {
  const x1 = a.x + CARD_W;
  const y1 = a.y + h / 2 + off;
  const x2 = b.x;
  const y2 = b.y + h / 2 + off;
  if (x2 > x1) {
    const dx = (x2 - x1) / 2;
    return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
  }
  // Backwards or in the same column: out to the right, round, into the left edge.
  const bend = 90;
  const up = y2 <= y1 ? -1 : 1;
  const mid = (Math.abs(y2 - y1) < 10 ? y1 + up * (CARD_H / 2 + 30) : (y1 + y2) / 2);
  return `M${x1},${y1} C${x1 + bend},${y1} ${x1 + bend},${mid} ${(x1 + x2) / 2},${mid} S${x2 - bend},${y2} ${x2},${y2}`;
}

/**
 * The map.
 *
 * @param p - The device, the selection and the ways out.
 * @param ref - The scale, driven from the toolbar.
 * @returns The map.
 */
export const MapView = forwardRef<MapViewHandle, MapViewProps>(function MapView(p, ref) {
  const { scenario, device } = p;
  const layout = useMemo(() => layoutMap(scenario, device), [scenario, device]);
  const at = useCallback((scene: string) => {
    const g = layout.places.get(scene) ?? { col: 0, row: 0 };
    return { x: MARGIN + g.col * COL_W, y: MARGIN + g.row * ROW_H };
  }, [layout]);
  const width = MARGIN * 2 + Math.max(1, layout.cols) * COL_W - (COL_W - CARD_W) + FINAL_W;
  const tall = !!p.transitions || (p.drafts?.size ?? 0) > 0;
  const height = MARGIN * 2 + Math.max(1, layout.rows) * ROW_H - (ROW_H - CARD_H) + (tall ? META_H : 0);

  const trans = p.transitions ?? null;
  const transOn = trans !== null;
  const hiddenKey = trans?.hidden.join("|") ?? "";
  const draftsOn = (p.drafts?.size ?? 0) > 0;
  const cardH = tall ? CARD_H + META_H : CARD_H;
  const dt = useMemo(() => (transOn ? deviceTransitions(scenario, device) : null), [transOn, scenario, device]);
  // Every pair, the filter aside: a selected scene keeps the scenes it is linked with in full (card 10.32).
  const allLines = useMemo(() => (dt ? transitionLines(dt.all, device) : []), [dt, device]);
  const tlines = useMemo(
    () => (dt ? transitionLines(filterTransitions(dt.all, hiddenKey ? hiddenKey.split("|") : [], device), device) : []),
    [dt, hiddenKey, device],
  );

  const routes = device.routes ?? [];
  const shown = transOn ? [] : shownRoutes(routes, p.route, p.off ?? []);
  const lines = useMemo(() => {
    const out: DrawnLine[] = [];
    for (const r of shown) {
      const color = routeColor(Math.max(0, routes.findIndex((x) => x.id === r.id)));
      for (const l of routeLines(scenario, device.id, r)) out.push({ route: r.id, milestone: l.milestone, color, from: l.from, to: l.to, offset: 0 });
    }
    // Lines of several routes on one pair of scenes run side by side (card 10.7).
    const pairs = new Map<string, DrawnLine[]>();
    for (const l of out) {
      const key = `${l.from}>${l.to}`;
      pairs.set(key, [...(pairs.get(key) ?? []), l]);
    }
    for (const group of pairs.values()) group.forEach((l, i) => { l.offset = (i - (group.length - 1) / 2) * 9; });
    return out;
  }, [shown, routes, scenario, device.id]);

  const sel = p.selection;
  const selScene = sel?.kind === "scene" && sel.device === device.id ? sel.scene : null;
  const selMilestone = sel?.kind === "milestone" && sel.device === device.id ? sel.milestone : null;
  const selPair = transOn && sel?.kind === "scenePair" && sel.device === device.id ? lineKey(sel.a, sel.b, device) : null;
  const linked = useMemo(() => {
    const out = new Set<string>();
    if (!selScene) return out;
    for (const l of allLines) {
      if (l.a === selScene) out.add(l.b);
      if (l.b === selScene) out.add(l.a);
    }
    return out;
  }, [allLines, selScene]);
  // A selected line the filter hides loses the selection (card 10.35).
  const lost = selPair !== null && !tlines.some((l) => `${l.a}>${l.b}` === selPair);
  const onClear = p.onClearSelection;
  useEffect(() => { if (lost) onClear?.(); }, [lost, onClear]);

  // The view: scale and pan of the map layer.
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  // The size of the field, for the frame of the minimap: it follows the panels and the window.
  const [boxSize, setBoxSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = () => setBoxSize((was) => (was.w === el.clientWidth && was.h === el.clientHeight ? was : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // The corner of the minimap (card 10.38): up when the legend and the minimap do not fit side by side.
  const [miniTop, setMiniTop] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    const legend = el?.querySelector<HTMLElement>(".tb-simed-maplegend");
    const mini = el?.querySelector<HTMLElement>(".tb-simed-minimap");
    // The legend of transitions stretches while the minimap is up: its own width is its min-width.
    const own = legend?.classList.contains("tb-simed-maplegend--cols") ? parseFloat(getComputedStyle(legend).minWidth) : NaN;
    const top = !!legend && !!mini && minimapOnTop(Number.isFinite(own) ? own : legend.offsetWidth, mini.offsetWidth, boxSize.w);
    if (top !== miniTop) setMiniTop(top);
  });
  const fit = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const k = Math.min(1, (el.clientWidth - 16) / width, (el.clientHeight - 16) / height);
    const scale = Math.max(MIN_SCALE, k);
    setView({ scale, x: (el.clientWidth - width * scale) / 2, y: Math.max(8, (el.clientHeight - height * scale) / 2) });
  }, [width, height]);
  const fitted = useRef(false);
  useLayoutEffect(() => {
    if (fitted.current) return;
    fitted.current = true;
    fit();
  }, [fit]);
  const zoomTo = (scale: number) => {
    const el = box.current;
    if (!el) return;
    const s = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale));
    const cx = el.clientWidth / 2;
    const cy = el.clientHeight / 2;
    setView((v) => ({ scale: s, x: cx - ((cx - v.x) / v.scale) * s, y: cy - ((cy - v.y) / v.scale) * s }));
  };
  const zoomRef = useRef(zoomTo);
  zoomRef.current = zoomTo;
  const scaleRef = useRef(view.scale);
  scaleRef.current = view.scale;
  useImperativeHandle(ref, () => ({
    fit,
    zoom: (dir) => zoomRef.current(scaleRef.current * (dir > 0 ? ZOOM_STEP : 1 / ZOOM_STEP)),
    zoomTo: (scale) => zoomRef.current(scale),
  }), [fit]);
  const onScale = p.onScale;
  useEffect(() => { onScale?.(view.scale); }, [view.scale, onScale]);

  // A drag: panning the empty map, or the arrow of a new transition from the point of the selected card.
  const drag = useRef<
    | { kind: "pan"; sx: number; sy: number; vx: number; vy: number }
    | { kind: "link"; from: string }
    | { kind: "relink"; from: string; to: string; route: string; milestone: string }
    | null
  >(null);
  // The line whose end is being dragged: drawn faded until the drag ends.
  const [moving, setMoving] = useState<string | null>(null);
  const [arrow, setArrow] = useState<{ from: string; x: number; y: number } | null>(null);
  const toMap = (cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (cx - r.left - view.x) / view.scale, y: (cy - r.top - view.y) / view.scale };
  };

  useEffect(() => {
    if (!arrow) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      drag.current = null;
      setArrow(null);
      setMoving(null);
      p.onLinkDrag?.(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [arrow]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    const end = t.closest<HTMLElement>("[data-relink]");
    if (end) {
      const l = lines.find((x) => `${x.route}/${x.milestone}/${x.to}` === end.dataset.relink);
      if (!l) return;
      e.preventDefault();
      e.stopPropagation();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      drag.current = { kind: "relink", from: l.from, to: l.to, route: l.route, milestone: l.milestone };
      const m = toMap(e.clientX, e.clientY);
      setArrow({ from: l.from, x: m.x, y: m.y });
      setMoving(end.dataset.relink!);
      return;
    }
    const handle = t.closest<HTMLElement>("[data-link-from]");
    if (handle) {
      e.preventDefault();
      e.stopPropagation();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      drag.current = { kind: "link", from: handle.dataset.linkFrom! };
      const m = toMap(e.clientX, e.clientY);
      setArrow({ from: handle.dataset.linkFrom!, x: m.x, y: m.y });
      p.onLinkDrag?.(handle.dataset.linkFrom!);
      return;
    }
    if (t.closest("[data-scene], [data-line]")) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === "pan") setView((v) => ({ ...v, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy }));
    else {
      const m = toMap(e.clientX, e.clientY);
      setArrow({ from: d.from, x: m.x, y: m.y });
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.kind === "pan") return;
    setArrow(null);
    if (d.kind === "relink") {
      setMoving(null);
      const under = document.elementFromPoint?.(e.clientX, e.clientY)?.closest<HTMLElement>("[data-scene]");
      const to = under?.dataset.scene;
      if (to && to !== d.from && to !== d.to) p.onRelink?.(d.route, d.milestone, d.from, to, { x: e.clientX, y: e.clientY });
      return;
    }
    p.onLinkDrag?.(null);
    // The card under the pointer: the capture keeps the target on the map, so the point is asked.
    const under = document.elementFromPoint?.(e.clientX, e.clientY)?.closest<HTMLElement>("[data-scene]");
    const to = under?.dataset.scene;
    if (to && to !== d.from) p.onLink(d.from, to, { x: e.clientX, y: e.clientY });
  };
  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey) zoomTo(view.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    else setView((v) => ({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) }));
  };

  const routeOf = (id: string) => routes.find((r) => r.id === id);
  const one = p.route ? routeOf(p.route) : undefined;
  const oneColor = one ? routeColor(routes.indexOf(one)) : undefined;
  const pendingColor = oneColor ?? "var(--ou-accent-default)";
  const optRoute = p.optimum ? routeOf(p.optimum.route) : undefined;
  const ends = (from: string, to: string) => {
    const a = at(from);
    const b = at(to);
    return linePath(a, b, 0);
  };

  return (
    <div className="tb-simed-mapwrap">
      {p.above}
      <div
        ref={box}
        className={`tb-simed-map tb-simed-map--device${arrow ? " is-linking" : ""}${p.minimap && miniTop ? " is-mini-top" : ""}`}
        role="region"
        aria-label={`Карта устройства «${device.title}»`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { drag.current = null; setArrow(null); setMoving(null); }}
        onWheel={onWheel}
      >
        <div className="tb-simed-map__clip">
        <div className="tb-simed-map__layer" style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
          <svg className="tb-simed-map__lines" width={width} height={height} aria-hidden="true">
            <defs>
              {[...new Set([...lines.map((l) => l.color), pendingColor])].map((c, i) => (
                <marker key={c} id={`tb-map-arrow-${i}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                  <path d="M0,0 L10,5 L0,10 z" fill={c} />
                </marker>
              ))}
              {transOn && (["base", "hl", "sel"] as const).map((k) => (
                <marker key={k} id={`tb-map-trans-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" orient="auto-start-reverse">
                  <path d="M0,0 L10,5 L0,10 z" className={`tb-simed-transarrow tb-simed-transarrow--${k}`} />
                </marker>
              ))}
            </defs>
            {(() => {
              const colors = [...new Set([...lines.map((l) => l.color), pendingColor])];
              const mark = (c: string) => `url(#tb-map-arrow-${colors.indexOf(c)})`;
              return (
                <>
                  {lines.map((l) => {
                    const d = linePath(at(l.from), at(l.to), l.offset);
                    const selected = selMilestone === l.milestone && (sel?.kind === "milestone" && sel.route === l.route);
                    return (
                      <g key={`${l.route}-${l.milestone}-${l.to}`}>
                        <path d={d} className={`tb-simed-mapline${selected ? " is-selected" : ""}${p.optimum ? (l.route === p.optimum.route ? " is-hl" : " is-faded") : ""}${moving === `${l.route}/${l.milestone}/${l.to}` ? " is-moving" : ""}`} style={{ stroke: l.color }} markerEnd={mark(l.color)} />
                      </g>
                    );
                  })}
                  {tlines.map((l) => {
                    const key = `${l.a}>${l.b}`;
                    const touches = selScene !== null && (l.a === selScene || l.b === selScene);
                    const state = selPair ? (key === selPair ? " is-selected" : " is-faded") : selScene ? (touches ? " is-hl" : " is-faded") : "";
                    const marker = `url(#tb-map-trans-${key === selPair ? "sel" : touches ? "hl" : "base"})`;
                    return (
                      <path
                        key={`t-${key}`}
                        d={linePath(at(l.a), at(l.b), 0, cardH)}
                        className={`tb-simed-transline${l.dashed ? " is-cond" : ""}${state}`}
                        markerEnd={l.forward ? marker : undefined}
                        markerStart={l.back ? marker : undefined}
                      />
                    );
                  })}
                  {p.pending && <path d={ends(p.pending.from, p.pending.to)} className="tb-simed-mapline is-pending" style={{ stroke: pendingColor }} markerEnd={mark(pendingColor)} />}
                  {arrow && (() => {
                    const a = at(arrow.from);
                    return <path d={`M${a.x + CARD_W},${a.y + CARD_H / 2} L${arrow.x},${arrow.y}`} className="tb-simed-mapline is-pending" style={{ stroke: pendingColor }} markerEnd={mark(pendingColor)} />;
                  })()}
                </>
              );
            })()}
          </svg>
          <svg className="tb-simed-map__hits" width={width} height={height}>
            {tlines.map((l) => {
              const n = (dt?.all ?? []).filter((x) => "scene" in x.to && ((x.from === l.a && x.to.scene === l.b) || (x.from === l.b && x.to.scene === l.a))).length;
              const t = (id: string) => device.scenes.find((x) => x.id === id)?.title ?? id;
              return (
                <path
                  key={`thit-${l.a}>${l.b}`}
                  data-line=""
                  d={linePath(at(l.a), at(l.b), 0, cardH)}
                  className="tb-simed-mapline__hit"
                  onClick={() => p.onSelect({ kind: "scenePair", device: device.id, a: l.a, b: l.b })}
                >
                  <title>{`${t(l.a)} ⇄ ${t(l.b)}: ${n} ${n === 1 ? "событие" : n < 5 ? "события" : "событий"}`}</title>
                </path>
              );
            })}
            {lines.map((l) => (
              <path
                key={`hit-${l.route}-${l.milestone}-${l.to}`}
                data-line=""
                d={linePath(at(l.from), at(l.to), l.offset)}
                className="tb-simed-mapline__hit"
                onClick={() => p.onSelect({ kind: "milestone", device: device.id, route: l.route, milestone: l.milestone })}
              >
                <title>{`${routeOf(l.route)?.title ?? ""}: ${device.scenes.find((x) => x.id === l.from)?.title ?? l.from} → ${device.scenes.find((x) => x.id === l.to)?.title ?? l.to}`}</title>
              </path>
            ))}
          </svg>
          {lines.filter((l) => selMilestone === l.milestone && sel?.kind === "milestone" && sel.route === l.route).map((l) => {
            const b = at(l.to);
            const key = `${l.route}/${l.milestone}/${l.to}`;
            return (
              <span
                key={`end-${key}`}
                className="tb-simed-mapline__end"
                data-relink={key}
                style={{ left: b.x, top: b.y + CARD_H / 2 + l.offset, ["--tb-route" as string]: l.color }}
                title="Тяните на другую сцену — переход поведёт туда"
                aria-label="Конец перехода"
              />
            );
          })}
          {device.scenes.map((sc) => {
            const pos = at(sc.id);
            const selected = selScene === sc.id;
            const start = sc.id === device.start;
            const end = sceneFinishes(scenario, sc);
            const facts = dt ? cardFacts(dt, sc.id) : null;
            const texts = facts ? cardTexts(facts) : null;
            const drafts = p.drafts?.get(sc.id) ?? 0;
            const draftTag = (
              <span className="tb-simed-mapcard__warn" title={DRAFTS_TIP}>
                <Icon name="triangle-alert" size={12} />{`заготовок ${drafts}`}
              </span>
            );
            const faded = (p.optimum && !p.optimum.scenes.includes(sc.id)) || (transOn && selScene !== null && !selected && !linked.has(sc.id));
            return (
              <div
                key={sc.id}
                data-scene={sc.id}
                className={`tb-simed-mapcard${selected ? " is-selected" : ""}${faded ? " is-faded" : ""}${arrow && arrow.from !== sc.id ? " is-target" : ""}`}
                style={{ left: pos.x, top: pos.y, width: CARD_W, height: cardH }}
                role="button"
                tabIndex={0}
                aria-label={`Сцена «${sc.title ?? sc.id}»`}
                onClick={() => p.onSelect({ kind: "scene", device: device.id, scene: sc.id })}
                onDoubleClick={() => p.onOpenScene(sc.id)}
                onKeyDown={(e) => { if (e.key === "Enter") p.onOpenScene(sc.id); }}
              >
                <Thumb scenario={scenario} device={device} scene={sc.id} />
                <div className="tb-simed-mapcard__title">
                  {start && <span title="Старт прогона"><Icon name="circle-play" size={14} /></span>}
                  <Text variant="body-s" weight={selected ? "semibold" : undefined}>{sc.title ?? sc.id}</Text>
                  {facts?.end === "провал при входе" && <span title="Провал при входе" style={{ display: "inline-flex", color: "var(--ou-error-default)" }}><Icon name="circle-x" size={14} /></span>}
                  {end && <span title="На сцене прогон завершается"><Icon name="circle-stop" size={14} /></span>}
                </div>
                {facts && texts && (
                  <div className="tb-simed-mapcard__meta" title="Сцены, откуда приходят, и сцены, куда ведут реакции">
                    {facts.unreachable ? <span className="tb-simed-mapcard__warn" title={UNREACHABLE_TIP}><Icon name="triangle-alert" size={12} />{texts.ins}</span> : <span>{texts.ins}</span>}
                    <span aria-hidden="true">·</span>
                    {facts.deadEnd ? <span className="tb-simed-mapcard__warn" title={DEAD_END_TIP}><Icon name="triangle-alert" size={12} />{texts.outs}</span> : <span>{texts.outs}</span>}
                    {drafts > 0 && <span aria-hidden="true">·</span>}
                    {drafts > 0 && draftTag}
                  </div>
                )}
                {!facts && draftsOn && <div className="tb-simed-mapcard__meta">{drafts > 0 && draftTag}</div>}
                {selected && !transOn && (
                  <span
                    className="tb-simed-mapcard__dot"
                    data-link-from={sc.id}
                    title="Тяните к другой сцене — новый переход маршрута"
                    aria-label="Новый переход маршрута"
                  />
                )}
              </div>
            );
          })}
        </div>
        </div>
        {transOn && (
          <div className="ou-card ou-card--outlined tb-simed-maplegend tb-simed-maplegend--cols" aria-label="Легенда">
            <span className="tb-simed-maplegend__item"><span className="tb-simed-linesample is-arrow" />переход реакции: стрелка — куда</span>
            <span className="tb-simed-maplegend__item"><span className="tb-simed-linesample is-dashed" />с условием, «иначе» или задержкой</span>
            <span className="tb-simed-maplegend__item"><span className="tb-simed-maplegend__sample">1 · 2</span>входов · выходов сцены; у конца прогона — «финал» или «провал при входе»</span>
            <span className="tb-simed-maplegend__item"><span className="tb-simed-mapcard__warn"><Icon name="triangle-alert" size={12} />0</span>тупик или недостижимая сцена</span>
            <span className="tb-simed-maplegend__item"><Icon name="circle-play" size={14} />старт</span>
            <span className="tb-simed-maplegend__item"><Icon name="circle-stop" size={14} />конец</span>
            <span className="tb-simed-maplegend__item"><span style={{ display: "inline-flex", color: "var(--ou-error-default)" }}><Icon name="circle-x" size={14} /></span>провал при входе</span>
          </div>
        )}
        {!transOn && <div className="ou-card ou-card--outlined tb-simed-maplegend" aria-label="Легенда">
          {optRoute && (
            <>
              <span className="tb-simed-maplegend__item">
                <span className="tb-simed-legend tb-simed-legend--opt" style={{ borderTopColor: routeColor(routes.indexOf(optRoute)) }} />
                {`оптимум — маршрут «${optRoute.title}»`}
              </span>
              <span className="tb-simed-maplegend__item"><span className="tb-simed-legend tb-simed-legend--faded" />другие маршруты</span>
            </>
          )}
          {shown.map((r) => (
            <span key={r.id} className="tb-simed-maplegend__item">
              <span className="tb-simed-legend" style={{ borderTopColor: routeColor(routes.indexOf(r)) }} />
              {r.title}
            </span>
          ))}
          <span className="tb-simed-maplegend__item"><Icon name="circle-play" size={14} />старт</span>
          <span className="tb-simed-maplegend__item"><Icon name="circle-stop" size={14} />конец</span>
        </div>}
        {p.minimap && (
          <Minimap
            map={{ w: width, h: height }}
            blocks={device.scenes.map((sc) => ({ id: sc.id, ...at(sc.id), w: CARD_W, h: cardH, hl: !!p.optimum?.scenes.includes(sc.id) }))}
            view={view}
            box={boxSize}
            onView={setView}
            top={miniTop}
          />
        )}
      </div>
      <Text variant="caption" tone="muted">
        {transOn
          ? "Линии — переходы реакций сцен, по одной на пару сцен. Клик по линии — чем связаны две сцены; двойной клик по сцене — её входы и выходы."
          : one
          ? `Маршрут «${one.title}»: тяните от точки выделенной сцены к другой — переход станет вехой маршрута. Двойной клик по сцене — вехи внутри неё.`
          : "Линии — переходы маршрутов. Выделите сцену и тяните от точки на её краю к другой сцене — новый переход маршрута. Двойной клик по сцене — вехи внутри неё."}
      </Text>
    </div>
  );
});
