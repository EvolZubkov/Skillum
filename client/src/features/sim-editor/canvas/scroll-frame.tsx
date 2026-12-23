/**
 * @module features/sim-editor/canvas/scroll-frame
 * @description A scrolling element as the editor draws it (step 10, cards 18.2, 18.4, 18.5, 18.14): the frame cuts the
 * panorama at the position of the view, the bar of the player stands over the far edge of the frame — its thumb is
 * dragged, a click on the track turns a screen — and, while the element is selected, the rest of the panorama shows
 * pale beyond the frame. The position is a view of the editor: the bar only reports the position asked for.
 */
import { useRef, type CSSProperties } from "react";
import type { Box } from "@shared/sim/contract";
import { frameLength } from "@shared/sim/scroll";
import { dragThumb, thumbOf, type Scroller } from "./scroll-stage";

/** The breadth of the player's bar, stage pixels (`shared/sim/player.ts`, `.tbsim__sbar`). */
export const BAR_PX = 14;

/** Props of {@link ScrollFrame}. */
export interface ScrollFrameProps {
  host: Scroller;
  /** Places a box of scene pixels in the layer of the canvas. */
  boxStyle: (b: Box) => CSSProperties;
  /** The scale of the view: the bar keeps the player's breadth on the stage. */
  scale: number;
  /** Classes of the frame: selection, a hidden element, a drop target. */
  cls?: string;
  /** Extra style of the frame: the shadow. */
  style?: CSSProperties;
  /** The rest of the panorama, pale beyond the frame (the element is selected). */
  ghost?: boolean;
  /** The bar takes the pointer; without it the bar is only drawn. */
  onScroll?: (pos: number) => void;
}

/**
 * The tiles of a panorama inside a box that shows it from a position, as percentages of the box.
 *
 * @param host - The scroller.
 * @param box - The box the tiles are drawn in: the frame, or the whole panorama.
 * @param pos - The position at the box's leading edge.
 * @returns The images.
 */
function tiles(host: Scroller, box: { w: number; h: number }, pos: number) {
  const y = host.el.scroll === "y";
  return host.pano.tiles.map((t) => {
    const along = t.offset - pos;
    const style: CSSProperties = {
      position: "absolute",
      left: `${((y ? 0 : along) / box.w) * 100}%`,
      top: `${((y ? along : 0) / box.h) * 100}%`,
      width: `${(t.media.w / box.w) * 100}%`,
      height: `${(t.media.h / box.h) * 100}%`,
    };
    return <img key={`${t.media.id}:${t.offset}`} className="tb-simed-scroll__tile" src={t.media.file} alt="" draggable={false} style={style} />;
  });
}

/**
 * A scrolling element on the canvas.
 *
 * @param p - The scroller and how it is drawn.
 * @returns The frame, its bar and the pale panorama.
 */
export function ScrollFrame(p: ScrollFrameProps) {
  const { host } = p;
  const el = host.el;
  const y = el.scroll === "y";
  const pano: Box = y
    ? { x: el.x, y: el.y - host.pos, w: host.pano.w, h: host.pano.h }
    : { x: el.x - host.pos, y: el.y, w: host.pano.w, h: host.pano.h };
  return (
    <>
      {p.ghost && (
        <div className="tb-simed-scroll__ghost" style={p.boxStyle(pano)} aria-hidden="true">
          {tiles(host, pano, 0)}
        </div>
      )}
      <div className={`tb-simed-scroll${p.cls ? ` ${p.cls}` : ""}`} style={{ ...p.boxStyle({ x: el.x, y: el.y, w: el.w, h: el.h }), ...p.style }}>
        {tiles(host, el, host.pos)}
        {host.max > 0 && <ScrollBar host={host} scale={p.scale} onScroll={p.onScroll} />}
      </div>
    </>
  );
}

/**
 * The bar of a frame: the player's look, a view control of the editor.
 *
 * @param p - The scroller, the scale and where the position goes.
 * @returns The bar.
 */
function ScrollBar({ host, scale, onScroll }: { host: Scroller; scale: number; onScroll?: (pos: number) => void }) {
  const y = host.el.scroll === "y";
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ start: number; client: number; length: number; host: Scroller } | null>(null);
  const t = thumbOf(host);
  const breadth = `${Math.max(8, BAR_PX * scale)}px`;
  const barStyle: CSSProperties = y ? { width: breadth } : { height: breadth };
  const thumbStyle: CSSProperties = y
    ? { top: `${t.from * 100}%`, height: `${t.size * 100}%` }
    : { left: `${t.from * 100}%`, width: `${t.size * 100}%` };
  const coord = (e: React.PointerEvent) => (y ? e.clientY : e.clientX);

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onScroll || e.button !== 0) return;
    // The bar is a view control: the canvas under it neither selects nor drags.
    e.stopPropagation();
    e.preventDefault();
    const r = track.current?.getBoundingClientRect();
    const length = r ? (y ? r.height : r.width) : 0;
    if (!r || length <= 0) return;
    const onThumb = (e.target as HTMLElement).classList.contains("tb-simed-scroll__thumb");
    if (onThumb) {
      drag.current = { start: host.pos, client: coord(e), length, host };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    // A click on the track turns a screen towards the pointer, as in the player.
    const at = (coord(e) - (y ? r.top : r.left)) / length;
    const page = frameLength(host.el);
    onScroll(host.pos + (at < t.from ? -page : page));
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !onScroll) return;
    e.stopPropagation();
    onScroll(dragThumb(d.host, d.start, (coord(e) - d.client) / d.length));
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    e.stopPropagation();
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return (
    <div
      ref={track}
      className={`tb-simed-scroll__bar tb-simed-scroll__bar--${host.el.scroll}${onScroll ? "" : " is-static"}`}
      style={barStyle}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onDoubleClick={(e) => e.stopPropagation()}
      aria-hidden="true"
    >
      <span className="tb-simed-scroll__thumb" style={thumbStyle} />
    </div>
  );
}
