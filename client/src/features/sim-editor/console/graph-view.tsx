/**
 * @module features/sim-editor/console/graph-view
 * @description The graph of a console session in place of the canvas (stage К2, task 5; card 17.6; decision 140):
 * the crumbs and the legend over it, the cards of the modes with their commands on the spot, the card «Во всех
 * режимах» dashed, the arrows of the commands that move the session, their names on the labels.
 *
 * With an attribute selected (card 17.11) the commands that write it are lit. In the layer of a route (card 17.14) the
 * milestones carry their numbers, the rest is faded, and a click on an arrow or a command puts or takes a milestone.
 * A click on a card selects the mode, on a command inside a card — the command on the spot, on an arrow or a name on
 * its label — that arrow. A card is dragged by its body: released, it stays there (`at`). A double click on the empty
 * graph adds a mode at that point. The point on the right edge of the selected mode starts a new arrow: released on
 * another mode, the window asks which command of the dictionary it is. Esc drops the arrow. The empty graph pans, the
 * wheel scrolls, Ctrl and the wheel scale; the scale is driven from the toolbar through {@link MapViewHandle}, as on
 * the map.
 *
 * The graph draws, it does not edit: every change goes through the callbacks.
 */
import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Breadcrumbs, Text } from "@skillum/ui-kit";
import type { ConsoleDef, Scenario } from "@shared/sim/contract";
import type { Selection } from "../document/selection";
import type { MapViewHandle } from "../map/map-view";
import { Icon } from "../window/icons";
import { routeCaption, routeKey } from "./route-model";
import {
  cardPlaces, edgeGeom, edgeLanes, EVERYWHERE, graphCards, graphEdges, graphSize, NODE_H, NODE_W, writesText,
  type CommandFacts, type GraphEdge, type Rect,
} from "./graph-model";

/** The limits of the scale and one step of «−» and «+». */
const MIN_SCALE = 0.2;
const MAX_SCALE = 2;
const ZOOM_STEP = 1.25;

/** The text under the graph. */
export const GRAPH_HINT = "Двойной клик по пустому месту — новый режим. Выделите режим и тяните от точки на его краю к другому режиму — новый переход.";

/** Props of {@link ConsoleGraph}. */
export interface ConsoleGraphProps {
  scenario: Scenario;
  console: ConsoleDef;
  selection: Selection | null;
  onSelect: (sel: Selection) => void;
  /** A card was dragged: where it stands now. */
  onMove: (mode: string, at: { x: number; y: number }) => void;
  /** A double click on the empty graph: a new mode there. */
  onAddMode: (at: { x: number; y: number }) => void;
  /** An arrow released on another mode, at a point of the window. */
  onLink: (from: string, to: string, at: { x: number; y: number }) => void;
  /** The arrow waiting for its command. */
  pending?: { from: string; to: string } | null;
  /** The scale changed: the toolbar shows it. */
  onScale?: (scale: number) => void;
  /** An attribute selected (card 17.11): the commands that write it are lit. */
  lit?: { field: string; title: string };
  /** The layer of a route (card 17.14): its title, the numbers of its milestones by {@link routeKey}, the click. */
  route?: {
    title: string;
    numbers: ReadonlyMap<string, number>;
    onToggle: (mode: string | undefined, command: string) => void;
    /** The milestone open in the panel (card 17.23), by {@link routeKey}: its command is selected. */
    open?: string;
    /** A click on the number of a milestone opens it. */
    onOpen?: (mode: string | undefined, command: string) => void;
  };
}

/**
 * The numbered disc of a milestone.
 *
 * @param p - The number and the route.
 * @returns The disc.
 */
function Disc({ n, route, onOpen }: { n: number; route: string; onOpen?: () => void }) {
  if (!onOpen) return <span className="tb-simed-cgraph__ms" title={`Веха ${n} маршрута «${route}»`}>{n}</span>;
  return (
    <span
      className="tb-simed-cgraph__ms"
      role="button"
      tabIndex={0}
      aria-label={`Веха ${n}: свойства`}
      title={`Веха ${n} маршрута «${route}» — свойства и условие`}
      onClick={(e) => { e.stopPropagation(); onOpen(); }}
      onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); onOpen(); } }}
    >
      {n}
    </span>
  );
}

/**
 * The marks of a command: a pencil when it writes, a line when it prints, an eraser when it clears the screen, a key
 * when it asks a password.
 *
 * @param p - The facts and whether the key is shown.
 * @returns The marks.
 */
function Marks({ facts, ask }: { facts: CommandFacts; ask?: boolean }) {
  const mark = (icon: string, tip: string) => (
    <span key={icon} role="img" aria-label={tip} title={tip} style={{ display: "inline-flex" }}><Icon name={icon} size={12} /></span>
  );
  return (
    <>
      {ask && facts.asks && mark("key-round", "Спрашивает пароль")}
      {facts.writes.length > 0 && mark("pen-line", writesText(facts).replace(/^п/, "П"))}
      {facts.prints && mark("text", "Выводит текст")}
      {facts.clears && mark("eraser", "Очищает экран")}
    </>
  );
}

/**
 * The legend over the graph (card 17.6).
 *
 * @returns The legend.
 */
function Legend({ route }: { route?: boolean }) {
  const item = (icon: React.ReactNode, text: string) => <span className="tb-simed-scenelegend__item">{icon}{text}</span>;
  return (
    <div className="tb-simed-scenelegend" aria-label="Легенда">
      {item(<Icon name="circle-play" size={12} />, "начальный режим")}
      {item(<span className="tb-simed-cgraph__legline" />, "команда меняет режим")}
      {item(<Icon name="corner-down-left" size={12} />, "команда на месте")}
      {item(<Icon name="pen-line" size={12} />, "пишет в атрибуты")}
      {item(<Icon name="text" size={12} />, "выводит текст")}
      {item(<Icon name="key-round" size={12} />, "спрашивает пароль")}
      {route && item(<span className="tb-simed-cgraph__ms">1</span>, "веха маршрута по порядку")}
    </div>
  );
}

/**
 * The graph.
 *
 * @param p - The console, the selection and the ways out.
 * @param ref - The scale, driven from the toolbar.
 * @returns The graph.
 */
export const ConsoleGraph = forwardRef<MapViewHandle, ConsoleGraphProps>(function ConsoleGraph(p, ref) {
  const { scenario, console: c } = p;
  const uid = useId().replace(/:/g, "");
  const cards = useMemo(() => graphCards(scenario, c), [scenario, c]);
  const edges = useMemo(() => graphEdges(scenario, c), [scenario, c]);
  const lanes = useMemo(() => edgeLanes(edges), [edges]);
  const places = useMemo(() => cardPlaces(c), [c]);

  // The heights of the cards, measured after they are drawn: the lines run between their real edges.
  const nodes = useRef(new Map<string, HTMLDivElement>());
  const [heights, setHeights] = useState<Record<string, number>>({});
  useLayoutEffect(() => {
    const next: Record<string, number> = {};
    let changed = false;
    for (const [id, el] of nodes.current) {
      next[id] = el.offsetHeight;
      if (heights[id] !== next[id]) changed = true;
    }
    if (changed || Object.keys(heights).length !== Object.keys(next).length) setHeights(next);
  });

  // A card being dragged stands where the pointer puts it until it is released.
  const [moving, setMoving] = useState<{ id: string; x: number; y: number } | null>(null);
  const rectOf = useCallback((id: string): Rect => {
    const at = moving?.id === id ? moving : places.get(id) ?? { x: 0, y: 0 };
    return { x: at.x, y: at.y, w: NODE_W, h: heights[id] ?? NODE_H };
  }, [places, heights, moving]);
  const rects = cards.map((x) => rectOf(x.id));
  const { w: width, h: height } = graphSize(rects);

  // The view: scale and pan of the graph layer.
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const fit = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const k = Math.min(1, (el.clientWidth - 16) / width, (el.clientHeight - 16) / height);
    const scale = Math.max(MIN_SCALE, k);
    setView({ scale, x: Math.max(8, (el.clientWidth - width * scale) / 2), y: Math.max(8, (el.clientHeight - height * scale) / 2) });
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

  const toGraph = (cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (cx - r.left - view.x) / view.scale, y: (cy - r.top - view.y) / view.scale };
  };

  // A drag: panning the empty graph, moving a card, or the arrow of a new transition from the point of a mode.
  const drag = useRef<
    | { kind: "pan"; sx: number; sy: number; vx: number; vy: number }
    | { kind: "move"; id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean }
    | { kind: "link"; from: string }
    | null
  >(null);
  const [arrow, setArrow] = useState<{ from: string; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!arrow) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      drag.current = null;
      setArrow(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [arrow]);

  const sel = p.selection;
  const selMode = sel?.kind === "console" && sel.console === c.id ? sel.mode : undefined;
  const scope = sel?.kind === "consoleScope" && sel.console === c.id ? sel : null;
  const selCard = scope ? scope.mode ?? EVERYWHERE : undefined;

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    const handle = t.closest<HTMLElement>("[data-link-from]");
    if (handle) {
      e.preventDefault();
      e.stopPropagation();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      drag.current = { kind: "link", from: handle.dataset.linkFrom! };
      const m = toGraph(e.clientX, e.clientY);
      setArrow({ from: handle.dataset.linkFrom!, ...m });
      return;
    }
    if (t.closest("[data-chip], [data-edge]")) return;
    const card = t.closest<HTMLElement>("[data-mode]");
    if (card) {
      const id = card.dataset.mode!;
      if (id === EVERYWHERE) return;
      const at = places.get(id) ?? { x: 0, y: 0 };
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      drag.current = { kind: "move", id, sx: e.clientX, sy: e.clientY, ox: at.x, oy: at.y, moved: false };
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === "pan") setView((v) => ({ ...v, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy }));
    else if (d.kind === "move") {
      const dx = (e.clientX - d.sx) / view.scale;
      const dy = (e.clientY - d.sy) / view.scale;
      if (!d.moved && Math.hypot(dx, dy) < 3) return;
      d.moved = true;
      setMoving({ id: d.id, x: Math.max(0, Math.round(d.ox + dx)), y: Math.max(0, Math.round(d.oy + dy)) });
    } else setArrow({ from: d.from, ...toGraph(e.clientX, e.clientY) });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.kind === "pan") return;
    if (d.kind === "move") {
      if (d.moved && moving) p.onMove(d.id, { x: moving.x, y: moving.y });
      else p.onSelect({ kind: "console", console: c.id, mode: d.id });
      setMoving(null);
      return;
    }
    setArrow(null);
    // The card under the pointer: the capture keeps the target on the graph, so the point is asked.
    const under = document.elementFromPoint?.(e.clientX, e.clientY)?.closest<HTMLElement>("[data-mode]");
    const to = under?.dataset.mode;
    if (to && to !== d.from && to !== EVERYWHERE) p.onLink(d.from, to, { x: e.clientX, y: e.clientY });
  };
  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey) zoomTo(view.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    else setView((v) => ({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) }));
  };
  const onDoubleClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("[data-mode], [data-edge], [data-chip]")) return;
    const m = toGraph(e.clientX, e.clientY);
    p.onAddMode({ x: Math.max(0, Math.round(m.x - NODE_W / 2)), y: Math.max(0, Math.round(m.y - NODE_H / 2)) });
  };

  const edgeSelected = (ed: GraphEdge) => scope !== null && scope.to === ed.to && (scope.mode ?? EVERYWHERE) === ed.from
    && ed.commands.some((x) => x.command === scope.command);
  const pickEdge = (ed: GraphEdge, command: string) => p.onSelect({
    kind: "consoleScope", console: c.id, ...(ed.from === EVERYWHERE ? {} : { mode: ed.from }), command, to: ed.to,
  });
  const othersOf = (from: string, to: string) => cards.filter((x) => x.id !== from && x.id !== to).map((x) => rectOf(x.id));
  const geomOf = (ed: GraphEdge) => edgeGeom(
    rectOf(ed.from), rectOf(ed.to), lanes.get(ed.key) ?? 0, ed.from === ed.to, othersOf(ed.from, ed.to),
  );
  const titleOf = (id: string) => cards.find((x) => x.id === id)?.title ?? id;
  const route = p.route;
  const modeOf = (card: string) => (card === EVERYWHERE ? undefined : card);
  // A milestone without a mode counts in any mode: it stands on every arrow and command of its command.
  const numberOf = (card: string, command: string) => route?.numbers.get(routeKey(modeOf(card), command)) ?? route?.numbers.get(routeKey(undefined, command));
  const onEdgeCommand = (ed: GraphEdge, command: string) => (route ? route.onToggle(modeOf(ed.from), command) : pickEdge(ed, command));
  const inRoute = (ed: GraphEdge) => ed.commands.some((x) => numberOf(ed.from, x.command) !== undefined);
  // The milestone open in the panel: its arrow or command is drawn selected.
  const isOpen = (card: string, command: string) => route?.open !== undefined
    && (route.open === routeKey(modeOf(card), command) || route.open === routeKey(undefined, command));
  const openOf = (card: string, command: string) => (route?.onOpen ? () => route.onOpen!(modeOf(card), command) : undefined);

  const selTitle = selMode !== undefined ? c.modes.find((m) => m.id === selMode)?.title : undefined;
  return (
    <div className="tb-simed-mapwrap">
      <Breadcrumbs
        items={[
          { label: "Консоли", onClick: (e) => { e.preventDefault(); p.onSelect({ kind: "section", section: "consoles" }); } },
          { label: c.title ?? c.id },
        ]}
      />
      <Legend route={!!route} />
      <div
        ref={box}
        className={`tb-simed-map tb-simed-cgraph${arrow ? " is-linking" : ""}`}
        role="region"
        aria-label={`Граф сессии: ${c.title ?? c.id}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { drag.current = null; setArrow(null); setMoving(null); }}
        onWheel={onWheel}
        onDoubleClick={onDoubleClick}
      >
        <div className="tb-simed-map__layer" style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
          <svg className="tb-simed-map__lines" width={width} height={height} aria-hidden="true">
            <defs>
              {(["base", "sel"] as const).map((k) => (
                <marker key={k} id={`${uid}-${k}`} markerUnits="userSpaceOnUse" markerWidth="14" markerHeight="14" viewBox="0 0 10 10" refX="9" refY="5" orient="auto">
                  <path className={`tb-simed-cgraph__headmark${k === "sel" ? " is-selected" : ""}`} d="M0,0 L10,5 L0,10 z" />
                </marker>
              ))}
            </defs>
            {edges.map((ed) => {
              const on = edgeSelected(ed) || ed.commands.some((x) => isOpen(ed.from, x.command));
              const ms = route ? (inRoute(ed) ? " is-route" : " is-faded") : "";
              return <path key={ed.key} d={geomOf(ed).d} className={`tb-simed-cgraph__edge${on ? " is-selected" : ""}${ms}`} markerEnd={`url(#${uid}-${on ? "sel" : "base"})`} />;
            })}
            {p.pending && (
              <path d={edgeGeom(rectOf(p.pending.from), rectOf(p.pending.to), 0, false, othersOf(p.pending.from, p.pending.to)).d} className="tb-simed-cgraph__edge is-pending" markerEnd={`url(#${uid}-sel)`} />
            )}
            {arrow && (() => {
              const a = rectOf(arrow.from);
              return <path d={`M${a.x + a.w},${a.y + a.h / 2} L${arrow.x},${arrow.y}`} className="tb-simed-cgraph__edge is-pending" markerEnd={`url(#${uid}-sel)`} />;
            })()}
          </svg>
          <svg className="tb-simed-map__hits" width={width} height={height}>
            {edges.map((ed) => (
              <path key={`hit-${ed.key}`} data-edge="" d={geomOf(ed).d} className="tb-simed-mapline__hit" onClick={() => onEdgeCommand(ed, ed.commands[0].command)}>
                <title>{`${ed.commands.map((x) => x.text).join(" · ")}: ${titleOf(ed.from)} → ${titleOf(ed.to)}`}</title>
              </path>
            ))}
          </svg>
          {cards.map((card) => {
            const r = rectOf(card.id);
            const global = card.id === EVERYWHERE;
            const selected = !global && selMode === card.id;
            return (
              <div
                key={card.id}
                ref={(el) => { if (el) nodes.current.set(card.id, el); else nodes.current.delete(card.id); }}
                data-mode={card.id}
                className={`tb-simed-cgraph__node${global ? " tb-simed-cgraph__node--global" : ""}${selected ? " is-selected" : ""}${arrow && arrow.from !== card.id && !global ? " is-target" : ""}${moving?.id === card.id ? " is-moving" : ""}`}
                style={{ left: r.x, top: r.y, width: NODE_W }}
                role={global ? "group" : "button"}
                tabIndex={global ? undefined : 0}
                aria-label={global ? "Во всех режимах" : `Режим «${card.title}»`}
                onKeyDown={(e) => { if (!global && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); p.onSelect({ kind: "console", console: c.id, mode: card.id }); } }}
              >
                <div className="tb-simed-cgraph__head">
                  {card.start && <span className="tb-simed-cgraph__start" role="img" aria-label="Начальный режим" title="Начальный режим"><Icon name="circle-play" size={16} /></span>}
                  {global && <Icon name="layers-2" size={14} />}
                  <Text variant="body-s" weight="semibold">{card.title}</Text>
                </div>
                {card.prompt && <span className="tb-simed-cgraph__prompt tb-simed-mono">{card.prompt}</span>}
                <div className="tb-simed-cgraph__here">
                  {card.here.map((h) => {
                    const on = scope !== null && scope.to === undefined && selCard === card.id && scope.command === h.command;
                    const n = numberOf(card.id, h.command);
                    const pick = () => (route
                      ? route.onToggle(modeOf(card.id), h.command)
                      : p.onSelect({ kind: "consoleScope", console: c.id, ...(global ? {} : { mode: card.id }), command: h.command }));
                    // The chip is a frame, not a button: the number of a milestone and the command are two buttons side
                    // by side in it (owner, 2026-12-23), so a screen reader never meets a button inside a button. A click
                    // anywhere on the frame still picks the command.
                    return (
                      <span
                        key={h.command}
                        data-chip=""
                        className={`tb-simed-cgraph__cmd${on || isOpen(card.id, h.command) ? " is-selected" : ""}${p.lit && h.facts.writeIds.includes(p.lit.field) ? " is-lit" : ""}${route && n === undefined ? " is-faded" : ""}`}
                        title={writesText(h.facts) || undefined}
                        onClick={pick}
                      >
                        {n !== undefined && route && <Disc n={n} route={route.title} onOpen={openOf(card.id, h.command)} />}
                        <span
                          className="tb-simed-cgraph__cmdbtn"
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => { if (e.key === "Enter") pick(); }}
                        >
                          <Icon name="corner-down-left" size={12} />
                          <span className="tb-simed-mono">{h.text}</span>
                          <Marks facts={h.facts} />
                        </span>
                      </span>
                    );
                  })}
                  {global && !card.here.length && <Text variant="caption" tone="muted">Команд нет</Text>}
                </div>
                {selected && (
                  <span className="tb-simed-mapcard__dot" data-link-from={card.id} title="Тяните к другому режиму — новый переход" aria-label="Новый переход" />
                )}
              </div>
            );
          })}
          {edges.map((ed) => {
            const g = geomOf(ed);
            const on = edgeSelected(ed) || ed.commands.some((x) => isOpen(ed.from, x.command));
            return (
              <span key={`lbl-${ed.key}`} data-edge="" className={`tb-simed-cgraph__label${on ? " is-selected" : ""}${route && !inRoute(ed) ? " is-faded" : ""}`} style={{ left: g.label.x, top: g.label.y }}>
                {ed.commands.map((x, i) => (
                  <span key={x.command} className={`tb-simed-cgraph__lcmd${p.lit && x.facts.writeIds.includes(p.lit.field) ? " is-lit" : ""}`}>
                    {i > 0 && <span aria-hidden="true">·</span>}
                    {route && numberOf(ed.from, x.command) !== undefined && <Disc n={numberOf(ed.from, x.command)!} route={route.title} onOpen={openOf(ed.from, x.command)} />}
                    <span
                      className={`tb-simed-mono${on && scope?.command === x.command ? " is-current" : ""}`}
                      role="button"
                      tabIndex={0}
                      aria-label={`Переход ${x.text}: ${titleOf(ed.from)} → ${titleOf(ed.to)}`}
                      onClick={() => onEdgeCommand(ed, x.command)}
                      onKeyDown={(e) => { if (e.key === "Enter") onEdgeCommand(ed, x.command); }}
                    >
                      {x.text}
                    </span>
                    <Marks facts={x.facts} ask />
                  </span>
                ))}
              </span>
            );
          })}
        </div>
      </div>
      <Text variant="caption" tone="muted">
        {route ? routeCaption(route.title, new Set(route.numbers.values()).size) : p.lit ? `Выделен атрибут «${p.lit.title}» · подсвечены команды, которые его пишут` : selTitle ? `Выделен режим «${selTitle}». ${GRAPH_HINT}` : GRAPH_HINT}
      </Text>
    </div>
  );
});
