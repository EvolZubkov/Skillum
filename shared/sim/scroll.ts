/**
 * @module shared/sim/scroll
 *
 * Scrolling elements of a scene (step 10, `docs/specs/sim-scenario/v2-design.md`, subsection 1.4;
 * `exchange-format.md`, section 5.2): the geometry of the frame and the panorama that the model, the
 * engine, the player and the editor share.
 *
 * A scrolling element has `scroll` and `tiles` instead of `media`. Its `x, y, w, h` are the FRAME —
 * the window on the scene; the PANORAMA is the tiles laid end to end along the axis. A scroll
 * POSITION is the panorama pixel at the frame's leading edge along the axis: 0 shows the start,
 * `maxScroll` shows the end. Zones with `in` are drawn in panorama coordinates.
 *
 * Pure and framework-free — safe to bundle into the SCORM runtime.
 */
import type { ActionCosts, Box, MediaItem, SceneElement, ScrollAxis, SimEvent } from "./contract";

export type { ScrollVia } from "./contract";
import { kindCost } from "./costs";
import { boundsOf, type ZoneShape } from "./geometry";

/** A scrolling element: one with `scroll`, its `tiles` and its frame size. */
export type ScrollingElement = SceneElement & { scroll: ScrollAxis; tiles: string[]; w: number; h: number };

/** A tile of a panorama: its image and where it starts along the axis, in panorama pixels. */
export interface PanoramaTile {
  media: MediaItem;
  offset: number;
}

/** The panorama of a scrolling element. */
export interface Panorama {
  axis: ScrollAxis;
  /** The whole panorama, in pixels. */
  w: number;
  h: number;
  tiles: PanoramaTile[];
}

/**
 * Is the element a scrolling one?
 *
 * @param el - A scene element.
 * @returns `true` when it has `scroll` and its tiles.
 */
export function isScrolling(el: SceneElement): el is ScrollingElement {
  return el.scroll !== undefined && Array.isArray(el.tiles) && el.w !== undefined && el.h !== undefined;
}

/**
 * The library images an element shows: its `media`, or the tiles of its panorama.
 *
 * @param el - A scene element.
 * @returns Image ids, in panorama order for a scrolling element.
 */
export function elementMediaIds(el: SceneElement): string[] {
  if (el.tiles) return el.tiles;
  return el.media !== undefined ? [el.media] : [];
}

/**
 * Does the element show the image — as its picture or as a tile of its panorama?
 *
 * @param el - A scene element.
 * @param media - An image id.
 * @returns `true` when the element uses it.
 */
export function elementUses(el: SceneElement, media: string): boolean {
  return elementMediaIds(el).includes(media);
}

/**
 * The name of an element for the analyst, as the editor shows it: the title of its image; a scrolling element — the
 * title of its first tile without the tile number (` · 2`), the name the panorama was stitched under.
 *
 * @param el - A scene element.
 * @param media - The library by id.
 * @returns The name; the element id when the image is not in the library.
 */
export function elementTitle(el: SceneElement, media: ReadonlyMap<string, Pick<MediaItem, "title">>): string {
  if (el.media !== undefined) return media.get(el.media)?.title || el.id;
  const first = el.tiles?.[0] !== undefined ? media.get(el.tiles[0])?.title : undefined;
  return first ? first.replace(/\s·\s\d+$/u, "") : el.id;
}

/**
 * The panorama of a scrolling element: the tiles end to end along the axis. The cross size is the
 * first tile's; a tile of another cross size is the model check's business, not this one's.
 *
 * @param el - A scrolling element.
 * @param media - The library by id.
 * @returns The panorama, or `null` when a tile is not in the library.
 */
export function panoramaOf(el: ScrollingElement, media: ReadonlyMap<string, MediaItem>): Panorama | null {
  const tiles: PanoramaTile[] = [];
  let along = 0;
  for (const id of el.tiles) {
    const m = media.get(id);
    if (!m) return null;
    tiles.push({ media: m, offset: along });
    along += el.scroll === "y" ? m.h : m.w;
  }
  if (!tiles.length) return null;
  const cross = el.scroll === "y" ? tiles[0].media.w : tiles[0].media.h;
  return el.scroll === "y" ? { axis: "y", w: cross, h: along, tiles } : { axis: "x", w: along, h: cross, tiles };
}

/**
 * The frame's size along the scroll axis.
 *
 * @param el - A scrolling element.
 * @returns Pixels.
 */
export function frameLength(el: ScrollingElement): number {
  return el.scroll === "y" ? el.h : el.w;
}

/**
 * The panorama's size along its axis.
 *
 * @param p - A panorama.
 * @returns Pixels.
 */
export function panoramaLength(p: Panorama): number {
  return p.axis === "y" ? p.h : p.w;
}

/**
 * The last scroll position: the end of the panorama at the frame's trailing edge.
 *
 * @param el - A scrolling element.
 * @param p - Its panorama.
 * @returns Pixels, `0` when the panorama is not longer than the frame.
 */
export function maxScroll(el: ScrollingElement, p: Panorama): number {
  return Math.max(0, panoramaLength(p) - frameLength(el));
}

/**
 * Is there nothing to scroll (card 18.3): a scrolling element of one tile whose panorama is not longer than the frame.
 * The editor shows such an element as a plain one with a warning; the player shows it as it is.
 *
 * @param el - A scene element.
 * @param media - The library by id.
 * @returns `true` for a scrolling element with nothing to scroll.
 */
export function isShortScroll(el: SceneElement, media: ReadonlyMap<string, MediaItem>): boolean {
  if (!isScrolling(el) || el.tiles.length !== 1) return false;
  const p = panoramaOf(el, media);
  return p !== null && maxScroll(el, p) === 0;
}

/**
 * A scroll position kept within the panorama.
 *
 * @param pos - The position asked for.
 * @param max - The last position (`maxScroll`).
 * @returns A whole number of pixels from 0 to `max`.
 */
export function clampScroll(pos: number, max: number): number {
  return Math.min(max, Math.max(0, Math.round(pos)));
}

/**
 * The frame of a scrolling element on the scene.
 *
 * @param el - A scrolling element.
 * @returns Stage pixels.
 */
export function frameBox(el: ScrollingElement): Box {
  return { x: el.x, y: el.y, w: el.w, h: el.h };
}

/** The shift from panorama to stage pixels at a scroll position. */
function offsetOf(el: ScrollingElement, pos: number): { dx: number; dy: number } {
  return el.scroll === "y" ? { dx: el.x, dy: el.y - pos } : { dx: el.x - pos, dy: el.y };
}

/**
 * A shape drawn in panorama pixels, moved to where it stands on the stage at a scroll position. The
 * frame clips it; this does not — the host clips by `frameBox`.
 *
 * @param shape - A zone shape in panorama pixels.
 * @param el - The scrolling element it lies in.
 * @param pos - The scroll position.
 * @returns The shape in stage pixels.
 */
export function toStage(shape: ZoneShape, el: ScrollingElement, pos: number): ZoneShape {
  const { dx, dy } = offsetOf(el, pos);
  if (shape.shape === "polygon") return { shape: "polygon", points: shape.points.map((p) => [p[0] + dx, p[1] + dy]) };
  return { ...shape, x: shape.x + dx, y: shape.y + dy };
}

/**
 * A stage point inside the frame, in panorama pixels.
 *
 * @param el - A scrolling element.
 * @param pos - The scroll position.
 * @param x - Stage x.
 * @param y - Stage y.
 * @returns The panorama point, or `null` when the point is outside the frame.
 */
export function toPanorama(el: ScrollingElement, pos: number, x: number, y: number): { x: number; y: number } | null {
  if (x < el.x || y < el.y || x >= el.x + el.w || y >= el.y + el.h) return null;
  const { dx, dy } = offsetOf(el, pos);
  return { x: x - dx, y: y - dy };
}

/** The span of a box along the scroll axis. */
function spanOf(b: Box, axis: ScrollAxis): [number, number] {
  return axis === "y" ? [b.y, b.y + b.h] : [b.x, b.x + b.w];
}

/**
 * Where a shape in the panorama stands against the frame at a scroll position: seen (it intersects the
 * frame), or hidden before or after it along the axis.
 *
 * @param shape - A zone shape in panorama pixels.
 * @param el - The scrolling element.
 * @param pos - The scroll position.
 * @returns `seen`, `before` (scroll back to it) or `after` (scroll on to it).
 */
export function sideOf(shape: ZoneShape, el: ScrollingElement, pos: number): "seen" | "before" | "after" {
  const [a, b] = spanOf(boundsOf(shape), el.scroll);
  if (b <= pos) return "before";
  if (a >= pos + frameLength(el)) return "after";
  return "seen";
}

/**
 * The nearest scroll position that shows a shape whole — as a browser scrolls a focused control into
 * view: it does not move when the shape is already whole in the frame; a shape longer than the frame is
 * aligned to its start.
 *
 * @param shape - A zone shape in panorama pixels.
 * @param el - The scrolling element.
 * @param pos - The scroll position now.
 * @param max - The last position (`maxScroll`).
 * @returns The position to scroll to.
 */
export function revealPos(shape: ZoneShape, el: ScrollingElement, pos: number, max: number): number {
  const [a, b] = spanOf(boundsOf(shape), el.scroll);
  const len = frameLength(el);
  if (a >= pos && b <= pos + len) return pos;
  if (b - a > len || a < pos) return clampScroll(a, max);
  return clampScroll(b - len, max);
}

/** A tile as it is seen on the stage at a scroll position: the whole tile placed, and what the frame cuts off it. */
export interface SeenTile {
  media: MediaItem;
  /** The whole tile in stage pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Pixels of the tile cut off by the frame on each side. */
  crop: { top: number; right: number; bottom: number; left: number };
}

/**
 * The tiles seen in the frame at a scroll position — what a picture of the screen at that moment draws (the miss map
 * of the analytics).
 *
 * @param el - A scrolling element.
 * @param pano - Its panorama.
 * @param pos - The scroll position.
 * @returns The tiles that intersect the frame, in order.
 */
export function seenTiles(el: ScrollingElement, pano: Panorama, pos: number): SeenTile[] {
  const len = frameLength(el);
  const { dx, dy } = offsetOf(el, pos);
  const out: SeenTile[] = [];
  for (const t of pano.tiles) {
    const long = el.scroll === "y" ? t.media.h : t.media.w;
    const before = Math.max(0, pos - t.offset);
    const after = Math.max(0, t.offset + long - (pos + len));
    if (before >= long || after >= long) continue;
    const crop = el.scroll === "y" ? { top: before, right: 0, bottom: after, left: 0 } : { top: 0, right: after, bottom: 0, left: before };
    const x = el.scroll === "y" ? dx : dx + t.offset;
    const y = el.scroll === "y" ? dy + t.offset : dy;
    out.push({ media: t.media, x, y, w: t.media.w, h: t.media.h, crop });
  }
  return out;
}

/** A series of scrolling ends after this pause, ms (v2-design.md, subsection 1.4). */
export const SCROLL_PAUSE_MS = 500;

/**
 * The cost of a series of scrolling: `scroll` of `settings.costs` (0.5 by default) for the series and
 * half of it for every screen of the path — 0.5 + 0.25 per screen with the defaults.
 *
 * @param costs - `settings.costs` of the scenario.
 * @param screens - The path of the series in frame lengths.
 * @returns Steps.
 */
export function scrollCost(costs: ActionCosts | undefined, screens: number): number {
  const k = kindCost("scroll", costs);
  return k + (k / 2) * Math.max(0, screens);
}

/**
 * What a Tab step pays for scrolling its element to the zone it lands on: the same as a series of
 * scrolling of that length ({@link scrollCost}), so that one movement of a list costs the same by the
 * wheel and by the keyboard. Tab presses one after another are one series: the first that scrolls the
 * element pays for the series, the next ones only for the path.
 *
 * @param costs - `settings.costs` of the scenario.
 * @param screens - The path of this step in frame lengths; 0 — nothing moved, nothing is paid.
 * @param goesOn - The step continues a run of Tab that has already scrolled this element.
 * @returns Steps, on top of the cost of the focus step.
 */
export function tabScrollCost(costs: ActionCosts | undefined, screens: number, goesOn: boolean): number {
  if (!(screens > 0)) return 0;
  const cost = scrollCost(costs, screens);
  return goesOn ? cost - scrollCost(costs, 0) : cost;
}

/**
 * Has the run of Tab that ends a protocol already scrolled an element? The run is read from the events,
 * not from the presses: what left no event cannot be replayed, and the replay must count the same cost.
 *
 * @param events - The protocol.
 * @param before - Look at the events before this index.
 * @param element - The scrolling element.
 */
export function tabScrolled(events: readonly SimEvent[], before: number, element: string): boolean {
  for (let i = before - 1; i >= 0; i -= 1) {
    const e = events[i];
    if (e.type !== "focus" || (e.key !== "Tab" && e.key !== "Shift+Tab")) return false;
    if (e.scrolled?.element === element) return true;
  }
  return false;
}

/** A direct scroll to a zone from the position of the first show (card 18.14). */
export interface DirectScroll {
  /** The position of the first show. */
  from: number;
  /** The nearest position that shows the zone whole; `from` when it is seen there already. */
  to: number;
  /** The path in frame lengths. */
  screens: number;
  /** The cost of the series; 0 — no scroll is needed. */
  cost: number;
}

/**
 * What the optimum pays to scroll straight to a zone inside a scrolling element from the position of its first show
 * (card 18.14): one series to the nearest position that shows the zone whole (`revealPos`), at `scroll` and half of it
 * per screen of the path ({@link scrollCost}) — the move the optimum makes. A route reaching the zone from another
 * position pays from there; this is the price of the row on its own.
 *
 * @param el - The scrolling element.
 * @param pano - Its panorama.
 * @param shape - The zone, panorama pixels.
 * @param costs - `settings.costs` of the scenario.
 * @returns The scroll.
 */
export function directScroll(el: ScrollingElement, pano: Panorama, shape: ZoneShape, costs: ActionCosts | undefined): DirectScroll {
  const max = maxScroll(el, pano);
  const from = clampScroll(el.start ?? 0, max);
  const to = revealPos(shape, el, from, max);
  const screens = Math.abs(to - from) / frameLength(el);
  return { from, to, screens, cost: to === from ? 0 : scrollCost(costs, screens) };
}
