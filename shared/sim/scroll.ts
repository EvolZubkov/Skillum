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
import type { MediaItem, SceneElement, ScrollAxis } from "./contract";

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
 * A scroll position kept within the panorama.
 *
 * @param pos - The position asked for.
 * @param max - The last position (`maxScroll`).
 * @returns A whole number of pixels from 0 to `max`.
 */
export function clampScroll(pos: number, max: number): number {
  return Math.min(max, Math.max(0, Math.round(pos)));
}
