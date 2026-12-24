/**
 * @module features/sim-editor/map/minimap-view
 * @description The minimap over the map (card 10.11, PLAN_sim_minimap.md): a card in the lower right corner of the
 * field with every scene as a block and the frame of the visible area. The frame is dragged, the view follows it; a
 * press off the frame centres the view there and keeps dragging; a click on the frame without a move centres the view
 * too. The scale never changes. The press stays on the minimap, so the map does not pan under it. Blocks of the optimum
 * route light while «Подсветить оптимум» is pressed (point 5 of the plan). The minimap is out of the tab order: the
 * general rules give dragging on the map no keyboard replacement (point 11).
 */
import { useRef, useState } from "react";
import { centerOn, dragView, minimapFrame, minimapPoint, minimapSize, type MapViewState, type Point, type Size } from "./minimap";

/** A scene on the minimap: its card on the map, in map pixels. */
export interface MinimapBlock {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** A scene of the optimum route while it is highlighted. */
  hl?: boolean;
}

/** Props of {@link Minimap}. */
export interface MinimapProps {
  /** The size of the map. */
  map: Size;
  blocks: MinimapBlock[];
  /** The view of the map and the size of its field. */
  view: MapViewState;
  box: Size;
  /** The view moved; the scale is the one given. */
  onView: (view: MapViewState) => void;
  /** The minimap stands in the top right corner: the legend beside it would not fit (card 10.38). */
  top?: boolean;
}

/** How far the pointer goes, in pixels of the screen, before a press on the frame becomes a drag. */
const SLOP = 3;

/**
 * The minimap.
 *
 * @param p - The map, its scenes, the view and the way to move it.
 * @returns The card.
 */
export function Minimap(p: MinimapProps) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ start: MapViewState; from: Point; sx: number; sy: number; moved: boolean; onFrame: boolean } | null>(null);
  const [grabbing, setGrabbing] = useState(false);
  const size = minimapSize(p.map);
  const frame = minimapFrame(p.view, p.box, p.map);
  const pointOf = (e: React.PointerEvent) => minimapPoint({ x: e.clientX, y: e.clientY }, svg.current!.getBoundingClientRect(), p.map);

  const onPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const at = pointOf(e);
    const onFrame = at.x >= frame.x && at.x <= frame.x + frame.w && at.y >= frame.y && at.y <= frame.y + frame.h;
    let start = p.view;
    if (!onFrame) {
      start = centerOn(at, p.view, p.box);
      p.onView(start);
    }
    drag.current = { start, from: at, sx: e.clientX, sy: e.clientY, moved: false, onFrame };
    setGrabbing(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    e.stopPropagation();
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < SLOP) return;
    d.moved = true;
    p.onView(dragView(d.start, d.from, pointOf(e)));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setGrabbing(false);
    if (!d) return;
    e.stopPropagation();
    // A click on the frame without a move centres the view there, as a click anywhere else does.
    if (!d.moved && d.onFrame) p.onView(centerOn(d.from, p.view, p.box));
  };

  return (
    <div
      className={`ou-card ou-card--outlined tb-simed-minimap${size.tall ? " is-tall" : ""}${p.top ? " tb-simed-minimap--top" : ""}`}
      aria-label="Миникарта"
      title="Миникарта: тяните рамку или кликните, куда перенести вид"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <svg
        ref={svg}
        viewBox={`0 0 ${p.map.w} ${p.map.h}`}
        preserveAspectRatio="xMidYMid meet"
        style={size.tall ? { width: size.w, height: size.h } : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { drag.current = null; setGrabbing(false); }}
        aria-hidden="true"
      >
        {p.blocks.map((b) => (
          <rect key={b.id} x={b.x} y={b.y} width={b.w} height={b.h} rx="8" className={`tb-simed-minimap__node${b.hl ? " is-hl" : ""}`} />
        ))}
        <rect className={`tb-simed-minimap__view${grabbing ? " is-grabbing" : ""}`} x={frame.x} y={frame.y} width={frame.w} height={frame.h} />
      </svg>
    </div>
  );
}
