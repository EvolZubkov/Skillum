/**
 * @module features/sim-editor/fragment/frame
 * @description The frame of the cut and the vertices of a polygon (plan Э9, decisions Э9-3 and Э9-10; cards 12.13,
 * 12.27): the frame is dragged by its body and eight markers, nudged by the arrows — 1 px, with Shift 10 px — and never
 * leaves the source; a polygon follows the rules of a polygon zone (decision 79): it closes on three vertices or more,
 * a vertex is dragged, the middle of a side adds one, a vertex is removed down to three, and «X, Y, Ш, В» move and
 * stretch the whole figure. Whole pixels of the source everywhere. Pure functions.
 */
import type { CutPoint, CutRect } from "./cut";

/** A marker of the frame: a corner or the middle of a side. */
export type FrameHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** The size of the source. */
export interface SourceSize {
  w: number;
  h: number;
}

/** The fewest vertices of a polygon. */
export const MIN_VERTICES = 3;

/**
 * A frame put inside the source in whole pixels, at least one pixel on a side.
 *
 * @param r - The frame.
 * @param src - The size of the source.
 * @returns The frame.
 */
export function clampFrame(r: CutRect, src: SourceSize): CutRect {
  const w = Math.max(1, Math.min(src.w, Math.round(r.w)));
  const h = Math.max(1, Math.min(src.h, Math.round(r.h)));
  const x = Math.max(0, Math.min(src.w - w, Math.round(r.x)));
  const y = Math.max(0, Math.min(src.h - h, Math.round(r.y)));
  return { x, y, w, h };
}

/**
 * The frame a cut opens with when nothing is given: half the source, in its middle.
 *
 * @param src - The size of the source.
 * @returns The frame.
 */
export function initialFrame(src: SourceSize): CutRect {
  const w = Math.max(1, Math.round(src.w / 2));
  const h = Math.max(1, Math.round(src.h / 2));
  return { x: Math.round((src.w - w) / 2), y: Math.round((src.h - h) / 2), w, h };
}

/**
 * The frame moved by its body; it stops at the sides of the source keeping its size.
 *
 * @param r - The frame.
 * @param dx - The shift along x, source pixels.
 * @param dy - The shift along y.
 * @param src - The size of the source.
 * @returns The frame.
 */
export function moveFrame(r: CutRect, dx: number, dy: number, src: SourceSize): CutRect {
  return clampFrame({ ...r, x: r.x + dx, y: r.y + dy }, src);
}

/**
 * The frame resized by a marker: the opposite side or corner stays; a side dragged past the other one stops a pixel
 * before it.
 *
 * @param r - The frame.
 * @param handle - The marker.
 * @param dx - The shift of the marker along x, source pixels.
 * @param dy - The shift along y.
 * @param src - The size of the source.
 * @returns The frame.
 */
export function resizeFrame(r: CutRect, handle: FrameHandle, dx: number, dy: number, src: SourceSize): CutRect {
  let left = r.x;
  let top = r.y;
  let right = r.x + r.w;
  let bottom = r.y + r.h;
  if (handle.includes("w")) left = Math.min(right - 1, Math.max(0, left + dx));
  if (handle.includes("e")) right = Math.max(left + 1, Math.min(src.w, right + dx));
  if (handle.includes("n")) top = Math.min(bottom - 1, Math.max(0, top + dy));
  if (handle.includes("s")) bottom = Math.max(top + 1, Math.min(src.h, bottom + dy));
  return clampFrame({ x: left, y: top, w: right - left, h: bottom - top }, src);
}

/**
 * The frame nudged by an arrow key.
 *
 * @param r - The frame.
 * @param key - `ArrowLeft`, `ArrowRight`, `ArrowUp` or `ArrowDown`.
 * @param shift - Shift is held: 10 px.
 * @param src - The size of the source.
 * @returns The frame, or `null` for another key.
 */
export function nudgeFrame(r: CutRect, key: string, shift: boolean, src: SourceSize): CutRect | null {
  const step = shift ? 10 : 1;
  const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  const v = d[key];
  return v ? moveFrame(r, v[0], v[1], src) : null;
}

/**
 * The box around the vertices of a polygon, whole pixels.
 *
 * @param points - The vertices.
 * @returns The box; an empty polygon gives a zero box.
 */
export function polygonBox(points: readonly CutPoint[]): CutRect {
  if (!points.length) return { x: 0, y: 0, w: 0, h: 0 };
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.floor(Math.min(...xs));
  const y = Math.floor(Math.min(...ys));
  return { x, y, w: Math.ceil(Math.max(...xs)) - x, h: Math.ceil(Math.max(...ys)) - y };
}

/**
 * The vertices moved and stretched from one box to another: «X, Y, Ш, В» of a polygon.
 *
 * @param points - The vertices.
 * @param to - The new box.
 * @returns The vertices, whole pixels.
 */
export function fitPolygon(points: readonly CutPoint[], to: CutRect): CutPoint[] {
  const from = polygonBox(points);
  const kx = from.w ? to.w / from.w : 1;
  const ky = from.h ? to.h / from.h : 1;
  return points.map(([x, y]) => [Math.round(to.x + (x - from.x) * kx), Math.round(to.y + (y - from.y) * ky)] as const);
}

/**
 * The polygon a rectangle gives when the shape turns into a polygon: four vertices at its corners.
 *
 * @param r - The frame.
 * @returns The vertices, clockwise from the top left.
 */
export function rectPolygon(r: CutRect): CutPoint[] {
  return [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
}

/**
 * A vertex inserted in the middle of a side: the side from vertex `i` to the next.
 *
 * @param points - The vertices of a closed polygon.
 * @param i - The first vertex of the side.
 * @returns The vertices.
 */
export function insertVertex(points: readonly CutPoint[], i: number): CutPoint[] {
  if (i < 0 || i >= points.length) return points.slice();
  const a = points[i];
  const b = points[(i + 1) % points.length];
  const mid: CutPoint = [Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2)];
  return [...points.slice(0, i + 1), mid, ...points.slice(i + 1)];
}

/**
 * A vertex removed; a polygon keeps at least three.
 *
 * @param points - The vertices.
 * @param i - The vertex.
 * @returns The vertices, or `null` when the polygon would have fewer than three.
 */
export function removeVertex(points: readonly CutPoint[], i: number): CutPoint[] | null {
  if (points.length <= MIN_VERTICES || i < 0 || i >= points.length) return null;
  return points.filter((_, k) => k !== i);
}

/**
 * A vertex moved, kept inside the source.
 *
 * @param points - The vertices.
 * @param i - The vertex.
 * @param to - The new place.
 * @param src - The size of the source.
 * @returns The vertices.
 */
export function moveVertex(points: readonly CutPoint[], i: number, to: CutPoint, src: SourceSize): CutPoint[] {
  const p: CutPoint = [Math.max(0, Math.min(src.w, Math.round(to[0]))), Math.max(0, Math.min(src.h, Math.round(to[1])))];
  return points.map((q, k) => (k === i ? p : q));
}

/**
 * Whether a polygon being drawn can be closed.
 *
 * @param points - The vertices set so far.
 * @returns `true` from three vertices on.
 */
export const canClose = (points: readonly CutPoint[]): boolean => points.length >= MIN_VERTICES;
