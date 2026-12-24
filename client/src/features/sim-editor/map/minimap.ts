/**
 * @module features/sim-editor/map/minimap
 * @description The model of the minimap of the map (card 10.11, PLAN_sim_minimap.md, decisions of section 3): pure
 * functions over the view of the map `{ scale, x, y }` — the translation and the scale of the map layer inside its
 * field. The frame of the visible area is clipped by the map; a view that left the map entirely presses the frame to
 * the nearest edge, so it stays visible (point 7). A click centres the view on a point of the map, dragging the frame
 * moves the view by the path of the pointer; neither changes the scale. The minimap is {@link MINIMAP_W} wide and no
 * higher than {@link MINIMAP_MAX_H}: a tall map narrows it, the proportions stay (point 6). It sits in the bottom right
 * corner beside the legend, or in the top right one when the two do not fit side by side (card 10.38, {@link minimapOnTop}).
 */

/** The view of the map: the scale and the translation of its layer, in pixels of the field. */
export interface MapViewState {
  scale: number;
  x: number;
  y: number;
}

/** A size, in pixels. */
export interface Size {
  w: number;
  h: number;
}

/** A rectangle in map pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A point. */
export interface Point {
  x: number;
  y: number;
}

/** The inner width of the minimap, its padding aside, in pixels of the screen. */
export const MINIMAP_W = 224;
/** The highest the drawing of the minimap gets, in pixels of the screen. */
export const MINIMAP_MAX_H = 160;
/** The least side of a frame pressed to the edge, as a share of the side of the map. */
const PRESSED = 0.04;

/**
 * One side of the frame: the visible span clipped by the map, pressed to the nearest edge when it misses the map.
 *
 * @param from - Where the visible span starts, in map pixels.
 * @param len - Its length.
 * @param size - The side of the map.
 * @returns The start and the length of the frame side.
 */
function side(from: number, len: number, size: number): [number, number] {
  const least = size * PRESSED;
  const a = Math.min(Math.max(from, 0), Math.max(0, size - least));
  const b = Math.max(a + least, Math.min(from + len, size));
  return [a, Math.min(b, size) - a];
}

/**
 * The frame of the visible area of the map.
 *
 * @param view - The view of the map.
 * @param box - The size of the field of the map.
 * @param map - The size of the map.
 * @returns The frame in map pixels.
 */
export function minimapFrame(view: MapViewState, box: Size, map: Size): Rect {
  const [x, w] = side(-view.x / view.scale, box.w / view.scale, map.w);
  const [y, h] = side(-view.y / view.scale, box.h / view.scale, map.h);
  return { x, y, w, h };
}

/**
 * The view with a point of the map in the centre of the field; the scale stays.
 *
 * @param p - The point, in map pixels.
 * @param view - The view now.
 * @param box - The size of the field.
 * @returns The new view.
 */
export function centerOn(p: Point, view: MapViewState, box: Size): MapViewState {
  return { scale: view.scale, x: box.w / 2 - p.x * view.scale, y: box.h / 2 - p.y * view.scale };
}

/**
 * The view while the frame is dragged: the frame follows the pointer, so the map goes the other way; the scale stays.
 *
 * @param start - The view when the drag began.
 * @param from - The point of the map under the pointer then.
 * @param to - The point of the map under the pointer now.
 * @returns The new view.
 */
export function dragView(start: MapViewState, from: Point, to: Point): MapViewState {
  return { scale: start.scale, x: start.x - (to.x - from.x) * start.scale, y: start.y - (to.y - from.y) * start.scale };
}

/**
 * The point of the map under the pointer on the minimap: the drawing fits the map into its box keeping proportions and
 * centres it (`preserveAspectRatio="xMidYMid meet"`).
 *
 * @param client - The pointer, in pixels of the screen.
 * @param rect - The box of the drawing on the screen.
 * @param map - The size of the map.
 * @returns The point in map pixels.
 */
export function minimapPoint(client: Point, rect: { left: number; top: number; width: number; height: number }, map: Size): Point {
  const k = Math.min(rect.width / map.w, rect.height / map.h) || 1;
  const ox = (rect.width - map.w * k) / 2;
  const oy = (rect.height - map.h * k) / 2;
  return { x: (client.x - rect.left - ox) / k, y: (client.y - rect.top - oy) / k };
}

/**
 * The size of the drawing of the minimap.
 *
 * @param map - The size of the map.
 * @returns The width and the height in pixels of the screen; `tall` — the height limit narrowed it.
 */
export function minimapSize(map: Size): Size & { tall: boolean } {
  const h = (MINIMAP_W * map.h) / map.w;
  if (h <= MINIMAP_MAX_H) return { w: MINIMAP_W, h, tall: false };
  return { w: (MINIMAP_MAX_H * map.w) / map.h, h: MINIMAP_MAX_H, tall: true };
}

/**
 * Whether the minimap goes up to the top right corner of the field (card 10.38). The legend and the minimap stand
 * 16 px from the edges of the area around the field, which is 24 px wider on each side, so they reach 8 px past the
 * field and keep 16 px between each other: side by side they need exactly the sum of their widths.
 *
 * @param legend - The width of the legend, in pixels.
 * @param minimap - The width of the minimap, in pixels.
 * @param field - The width of the field of the map, in pixels; 0 while it is not measured.
 * @returns `true` — the two do not fit side by side, the minimap goes up.
 */
export function minimapOnTop(legend: number, minimap: number, field: number): boolean {
  return field > 0 && legend + minimap > field;
}
