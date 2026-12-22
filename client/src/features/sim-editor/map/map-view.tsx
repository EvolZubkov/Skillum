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
 * The tools of the map stand on the toolbar of the window (finding 6 of the Э8 acceptance, owner decision 2026-10-17):
 * the map gives its scale through {@link MapViewHandle} and `onScale`; the legend is a card over the map, bottom left.
 *
 * The map draws, it does not edit: every change goes through the callbacks.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Text } from "@skillum/ui-kit";
import type { Scenario, Variant } from "@shared/sim/contract";
import { routeLines } from "../document/route-edit";
import { shownRoutes } from "./layers";
import type { Selection } from "../document/selection";
import { routeColor } from "../tree/tree-model";
import { sceneSize } from "../canvas/scene-canvas";
import { Icon } from "../window/icons";
import { layoutMap, sceneFinishes } from "./map-layout";

/** The size of a card and of the grid of the map, in map pixels. */
export const CARD_W = 200;
const THUMB_H = 125;
export const CARD_H = THUMB_H + 30;
const COL_W = 280;
const ROW_H = 210;
const MARGIN = 48;
/** Room right of a card for the finale mark. */
const FINAL_W = 40;

/** A transition being laid: the arrow from a card to another while the window asks about it. */
export interface PendingLink {
  from: string;
  to: string;
}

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
 * @returns The SVG path.
 */
function linePath(a: { x: number; y: number }, b: { x: number; y: number }, off: number): string {
  const x1 = a.x + CARD_W;
  const y1 = a.y + CARD_H / 2 + off;
  const x2 = b.x;
  const y2 = b.y + CARD_H / 2 + off;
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
  const height = MARGIN * 2 + Math.max(1, layout.rows) * ROW_H - (ROW_H - CARD_H);

  const routes = device.routes ?? [];
  const shown = shownRoutes(routes, p.route, p.off ?? []);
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

  // The view: scale and pan of the map layer.
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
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
      <div
        ref={box}
        className={`tb-simed-map${arrow ? " is-linking" : ""}`}
        role="region"
        aria-label={`Карта устройства «${device.title}»`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { drag.current = null; setArrow(null); setMoving(null); }}
        onWheel={onWheel}
      >
        <div className="tb-simed-map__layer" style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
          <svg className="tb-simed-map__lines" width={width} height={height} aria-hidden="true">
            <defs>
              {[...new Set([...lines.map((l) => l.color), pendingColor])].map((c, i) => (
                <marker key={c} id={`tb-map-arrow-${i}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                  <path d="M0,0 L10,5 L0,10 z" fill={c} />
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
            return (
              <div
                key={sc.id}
                data-scene={sc.id}
                className={`tb-simed-mapcard${selected ? " is-selected" : ""}${p.optimum && !p.optimum.scenes.includes(sc.id) ? " is-faded" : ""}${arrow && arrow.from !== sc.id ? " is-target" : ""}`}
                style={{ left: pos.x, top: pos.y, width: CARD_W, height: CARD_H }}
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
                  {end && <span title="На сцене прогон завершается"><Icon name="circle-stop" size={14} /></span>}
                </div>
                {selected && (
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
        <div className="ou-card ou-card--outlined tb-simed-maplegend" aria-label="Легенда">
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
        </div>
      </div>
      <Text variant="caption" tone="muted">
        {one
          ? `Маршрут «${one.title}»: тяните от точки выделенной сцены к другой — переход станет вехой маршрута. Двойной клик по сцене — вехи внутри неё.`
          : "Линии — переходы маршрутов. Выделите сцену и тяните от точки на её краю к другой сцене — новый переход маршрута. Двойной клик по сцене — вехи внутри неё."}
      </Text>
    </div>
  );
});
