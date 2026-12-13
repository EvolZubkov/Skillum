/**
 * @module features/sim-editor/canvas/geometry
 * @description Geometry of canvas edits in the scenario editor window (plan Э3, decision Э3-2): moving and
 * resizing frames by their handles, editing polygon vertices, hit tests for vertices, edges and edge midpoints,
 * and the view transform of the scene — scale and pan — with the one function that turns a pointer position into
 * scene coordinates. Pure, without the DOM, so every rule is tested without a browser.
 *
 * Scene coordinates are device pixels and are stored as integers: every function that yields a coordinate rounds
 * it. Whether a polygon is usable is decided by `polygonProblem` of `shared/sim/geometry` — the same rule as the
 * scenario checks (decision 17).
 */
import type { Box, Size } from "@shared/sim/contract";
import { polygonProblem, type Point } from "@shared/sim/geometry";

/** The smallest side of a frame a handle can leave, in scene pixels. */
export const MIN_SIZE = 4;

/** The fewest vertices a polygon zone has (decision 79). */
export const MIN_VERTICES = 3;

/** Bounds of the canvas scale: 25–400 % (plan Э3, decision Э3-6). */
export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 4;

/** The steps of Ctrl+«+» and Ctrl+«−». */
export const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;

/** A resize handle of a frame: a corner or the middle of a side, by compass direction. */
export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

/** Scale and pan of the canvas: a scene point (x, y) is drawn at (panX + x·scale, panY + y·scale). */
export interface View {
  scale: number;
  panX: number;
  panY: number;
}

const round = (v: number) => Math.round(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Move a frame.
 *
 * @param b the frame
 * @param dx shift along x, scene pixels
 * @param dy shift along y, scene pixels
 * @returns the moved frame, rounded to whole pixels
 */
export function moveBox(b: Box, dx: number, dy: number): Box {
  return { x: round(b.x + dx), y: round(b.y + dy), w: b.w, h: b.h };
}

/**
 * Resize a frame by one of its handles; the opposite side or corner stays. The frame never gets smaller than
 * {@link MIN_SIZE} and never turns inside out.
 *
 * @param b the frame
 * @param handle the handle being dragged
 * @param dx shift of the pointer along x, scene pixels
 * @param dy shift of the pointer along y, scene pixels
 * @returns the new frame, rounded to whole pixels
 */
export function resizeBox(b: Box, handle: Handle, dx: number, dy: number): Box {
  let left = b.x;
  let top = b.y;
  let right = b.x + b.w;
  let bottom = b.y + b.h;
  if (handle.includes("w")) left = Math.min(left + dx, right - MIN_SIZE);
  if (handle.includes("e")) right = Math.max(right + dx, left + MIN_SIZE);
  if (handle.includes("n")) top = Math.min(top + dy, bottom - MIN_SIZE);
  if (handle.includes("s")) bottom = Math.max(bottom + dy, top + MIN_SIZE);
  const x = round(left);
  const y = round(top);
  return { x, y, w: round(right) - x, h: round(bottom) - y };
}

/**
 * The eight handles of a frame, clockwise from the top left corner.
 *
 * @param b the frame
 * @returns each handle with its position in scene coordinates
 */
export function boxHandles(b: Box): { handle: Handle; x: number; y: number }[] {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const r = b.x + b.w;
  const btm = b.y + b.h;
  return [
    { handle: "nw", x: b.x, y: b.y }, { handle: "n", x: cx, y: b.y }, { handle: "ne", x: r, y: b.y },
    { handle: "e", x: r, y: cy }, { handle: "se", x: r, y: btm }, { handle: "s", x: cx, y: btm },
    { handle: "sw", x: b.x, y: btm }, { handle: "w", x: b.x, y: cy },
  ];
}

/**
 * The frame spanned by two points, whichever corner each is — the selection frame of a drag over empty space.
 *
 * @param a one corner
 * @param b the opposite corner
 * @returns the frame, rounded to whole pixels
 */
export function normalizedBox(a: Point, b: Point): Box {
  const x = round(Math.min(a[0], b[0]));
  const y = round(Math.min(a[1], b[1]));
  return { x, y, w: round(Math.max(a[0], b[0])) - x, h: round(Math.max(a[1], b[1])) - y };
}

/**
 * Do two frames overlap (touching edges count)?
 *
 * @param a a frame
 * @param b another frame
 * @returns true when they share at least one point
 */
export function boxesIntersect(a: Box, b: Box): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}

/**
 * Shift held while dragging: the move goes strictly along the axis the pointer went further along (decision 80).
 *
 * @param dx shift along x
 * @param dy shift along y
 * @returns the shift with the shorter axis zeroed
 */
export function axisLock(dx: number, dy: number): [number, number] {
  return Math.abs(dx) >= Math.abs(dy) ? [dx, 0] : [0, dy];
}

/**
 * The shift an arrow key gives to the selected objects: 1 px, with Shift 10 px (decision 73).
 *
 * @param key `KeyboardEvent.key`
 * @param shift whether Shift is held
 * @returns the shift, or `null` when the key is not an arrow
 */
export function nudgeStep(key: string, shift: boolean): [number, number] | null {
  const step = shift ? 10 : 1;
  switch (key) {
    case "ArrowLeft": return [-step, 0];
    case "ArrowRight": return [step, 0];
    case "ArrowUp": return [0, -step];
    case "ArrowDown": return [0, step];
    default: return null;
  }
}

/**
 * Move a whole polygon.
 *
 * @param points the vertices
 * @param dx shift along x
 * @param dy shift along y
 * @returns new vertices, rounded to whole pixels
 */
export function movePoints(points: Point[], dx: number, dy: number): Point[] {
  return points.map(([x, y]) => [round(x + dx), round(y + dy)] as Point);
}

/**
 * Put one vertex at a new place.
 *
 * @param points the vertices
 * @param index the vertex
 * @param x its new x
 * @param y its new y
 * @returns new vertices; the input is not changed
 */
export function movePoint(points: Point[], index: number, x: number, y: number): Point[] {
  return points.map((p, i) => (i === index ? [round(x), round(y)] as Point : p));
}

/**
 * The middle of a side; side `i` runs from vertex `i` to the next one, the last side back to the first vertex.
 *
 * @param points the vertices
 * @param edge the side
 * @returns its midpoint, not rounded — it is a handle position
 */
export function edgeMidpoint(points: Point[], edge: number): Point {
  const a = points[edge];
  const b = points[(edge + 1) % points.length];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/**
 * Add a vertex on a side: it follows the side's first vertex, the later vertices shift by one (card 4.14).
 *
 * @param points the vertices
 * @param edge the side
 * @param p the new vertex
 * @returns new vertices; the input is not changed
 */
export function insertVertex(points: Point[], edge: number, p: Point): Point[] {
  const next = points.slice();
  next.splice(edge + 1, 0, [round(p[0]), round(p[1])]);
  return next;
}

/**
 * Remove a vertex while more than {@link MIN_VERTICES} are left (card 4.9).
 *
 * @param points the vertices
 * @param index the vertex
 * @returns new vertices, or `null` when the polygon would have fewer than three
 */
export function removeVertex(points: Point[], index: number): Point[] | null {
  if (points.length <= MIN_VERTICES) return null;
  return points.filter((_, i) => i !== index);
}

const dist2 = (ax: number, ay: number, bx: number, by: number) => (ax - bx) ** 2 + (ay - by) ** 2;

/**
 * The vertex under the pointer.
 *
 * @param points the vertices
 * @param x pointer x, scene pixels
 * @param y pointer y, scene pixels
 * @param tol how far from the vertex still counts, scene pixels
 * @returns the index of the nearest vertex within `tol`, or -1
 */
export function hitVertex(points: Point[], x: number, y: number, tol: number): number {
  let best = -1;
  let bestD = tol * tol;
  points.forEach(([px, py], i) => {
    const d = dist2(px, py, x, y);
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

/**
 * The edge-midpoint handle under the pointer.
 *
 * @param points the vertices
 * @param x pointer x, scene pixels
 * @param y pointer y, scene pixels
 * @param tol how far still counts, scene pixels
 * @returns the side whose midpoint is nearest within `tol`, or -1
 */
export function hitMidpoint(points: Point[], x: number, y: number, tol: number): number {
  return hitVertex(points.map((_, i) => edgeMidpoint(points, i)), x, y, tol);
}

/**
 * The side under the pointer and the point of it nearest to the pointer — where «Добавить вершину» puts the vertex.
 *
 * @param points the vertices
 * @param x pointer x, scene pixels
 * @param y pointer y, scene pixels
 * @param tol how far from the side still counts, scene pixels
 * @returns the nearest side within `tol` and the point on it (rounded), or `null`
 */
export function hitEdge(points: Point[], x: number, y: number, tol: number): { edge: number; point: Point } | null {
  let found: { edge: number; point: Point } | null = null;
  let bestD = tol * tol;
  for (let i = 0; i < points.length; i += 1) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % points.length];
    const len2 = dist2(ax, ay, bx, by);
    const t = len2 === 0 ? 0 : clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len2, 0, 1);
    const px = ax + t * (bx - ax);
    const py = ay + t * (by - ay);
    const d = dist2(px, py, x, y);
    if (d <= bestD) {
      bestD = d;
      found = { edge: i, point: [round(px), round(py)] };
    }
  }
  return found;
}

/**
 * Why the outline cannot be a zone — the rule of the scenario checks (decision 17).
 *
 * @param points the vertices
 * @returns the reason, or `null` when the polygon is usable
 */
export function polygonError(points: Point[]): string | null {
  return polygonProblem(points);
}

/**
 * Pointer position to scene coordinates.
 *
 * @param v the view
 * @param sx x relative to the canvas viewport, CSS pixels
 * @param sy y relative to the canvas viewport, CSS pixels
 * @returns the scene point, not rounded
 */
export function toScene(v: View, sx: number, sy: number): Point {
  return [(sx - v.panX) / v.scale, (sy - v.panY) / v.scale];
}

/**
 * Scene coordinates to a position in the canvas viewport.
 *
 * @param v the view
 * @param x scene x
 * @param y scene y
 * @returns the viewport point, CSS pixels
 */
export function toScreen(v: View, x: number, y: number): Point {
  return [v.panX + x * v.scale, v.panY + y * v.scale];
}

/**
 * Change the scale keeping the scene point under the pointer where it is (Ctrl + wheel, Ctrl+«+» and Ctrl+«−»).
 *
 * @param v the view
 * @param scale the wanted scale; clamped to 25–400 %
 * @param sx pointer x in the viewport
 * @param sy pointer y in the viewport
 * @returns the new view
 */
export function zoomAt(v: View, scale: number, sx: number, sy: number): View {
  const next = clamp(scale, ZOOM_MIN, ZOOM_MAX);
  const k = next / v.scale;
  return { scale: next, panX: sx - (sx - v.panX) * k, panY: sy - (sy - v.panY) * k };
}

/**
 * «Вписать в окно»: the whole scene, centred, with a margin around it.
 *
 * @param scene the scene size (device pixels)
 * @param viewport the viewport size (CSS pixels)
 * @param margin the margin on every side, CSS pixels
 * @returns the view; the scale stays within 25–400 %
 */
export function fitView(scene: Size, viewport: Size, margin: number): View {
  const w = Math.max(1, viewport.w - margin * 2);
  const h = Math.max(1, viewport.h - margin * 2);
  const scale = clamp(Math.min(w / scene.w, h / scene.h), ZOOM_MIN, ZOOM_MAX);
  return { scale, panX: (viewport.w - scene.w * scale) / 2, panY: (viewport.h - scene.h * scale) / 2 };
}

/**
 * The next scale step up or down from the current one.
 *
 * @param scale the current scale
 * @param dir +1 — larger, -1 — smaller
 * @returns the next step; at a bound the bound itself
 */
export function nextZoom(scale: number, dir: 1 | -1): number {
  const eps = 1e-6;
  if (dir > 0) return ZOOM_STEPS.find((s) => s > scale + eps) ?? ZOOM_MAX;
  return [...ZOOM_STEPS].reverse().find((s) => s < scale - eps) ?? ZOOM_MIN;
}
