/**
 * @module features/sim-editor/canvas/gesture
 * @description What the pointer does on the canvas of a scene (plan Э3, tasks 3–6; cards 4.2–4.4, 4.7–4.10, 4.12–4.14),
 * without the DOM: what lies under a point (`hitAt`), and how a drag turns into a document — moving the selected
 * objects, resizing a frame by a handle, dragging a vertex or the middle of a side, drawing a zone (`dragDocument`).
 * The window shows each frame of a drag as a preview and records the release as one edit (decision Э3-3); the line
 * over the canvas says what the author can do now (`statusLine`, the texts of the accepted wireframe).
 */
import type { Box, Scenario, Scene, Zone } from "@shared/sim/contract";
import { boundsOf, contains, type Point } from "@shared/sim/geometry";
import { addZone, frameOf, isSceneShot, moveObjects, setFrame, setZonePoints, type ObjectRef } from "../document/objects";
import {
  axisLock, boxHandles, edgeMidpoint, hitEdge, hitMidpoint, hitVertex, insertVertex, movePoint, normalizedBox, resizeBox,
  MIN_SIZE, type Handle,
} from "./geometry";
import { plural } from "../window/save-status";

/** A tool of the canvas (decision Э3-7). «Место поля» comes with stage Э4. */
export type CanvasTool = "select" | "rect" | "ellipse" | "polygon";

/** What lies under a point of the canvas. */
export type Hit =
  | { kind: "vertex"; zone: string; index: number }
  | { kind: "mid"; zone: string; edge: number }
  | { kind: "handle"; ref: ObjectRef; handle: Handle }
  | { kind: "edge"; zone: string; edge: number; point: Point }
  | { kind: "object"; ref: ObjectRef }
  | { kind: "empty" };

/** A drag in progress, from the press of the button to its release. */
export type Drag =
  | { kind: "move"; refs: ObjectRef[]; start: Point }
  | { kind: "resize"; ref: ObjectRef; handle: Handle; frame: Box; start: Point }
  | { kind: "vertex"; zone: string; index: number; points: Point[]; start: Point }
  | { kind: "mid"; zone: string; edge: number; points: Point[]; start: Point }
  | { kind: "draw"; shape: "rect" | "ellipse"; start: Point }
  | { kind: "marquee"; start: Point; add: boolean };

/** The objects of the scene the window has selected. */
export interface CanvasSelection {
  /** Every selected object of this scene, the primary last. */
  objects: ObjectRef[];
  /** The one selected object, when exactly one is selected. */
  single: ObjectRef | null;
}

/**
 * Whether a zone is a polygon.
 *
 * @param z - The zone.
 * @returns `true` for `shape: "polygon"`.
 */
export const isPolygon = (z: Zone): z is Zone & { shape: "polygon"; points: Point[] } => z.shape === "polygon";

/**
 * The zone a reference names.
 *
 * @param scene - The scene.
 * @param id - The zone id.
 * @returns The zone, or `undefined`.
 */
export const zoneOf = (scene: Scene, id: string): Zone | undefined => scene.zones?.find((z) => z.id === id);

/**
 * Whether an object can be resized by handles: a rectangle or ellipse zone, an element other than the screenshot.
 *
 * @param scene - The scene.
 * @param ref - The object.
 * @returns `true` when the frame has handles.
 */
export function hasHandles(scene: Scene, ref: ObjectRef): boolean {
  if (ref.kind === "zone") {
    const z = zoneOf(scene, ref.id);
    return !!z && !isPolygon(z);
  }
  return !isSceneShot(scene, ref.id) && (scene.elements ?? []).some((e) => e.id === ref.id);
}

/**
 * What lies under a point: on the selected polygon its vertices, the middles of its sides and its sides; on the one
 * selected frame its handles; then zones from the top (zones lie over elements), then elements from the top. The
 * screenshot of the scene is the empty place of the canvas; a hidden element is hit only while it is selected.
 *
 * @param s - The document.
 * @param scene - The scene.
 * @param p - The point, scene pixels.
 * @param tol - How far from a marker still counts, scene pixels.
 * @param sel - The selection.
 * @returns What is hit.
 */
export function hitAt(s: Scenario, scene: Scene, p: Point, tol: number, sel: CanvasSelection): Hit {
  const [x, y] = p;
  const one = sel.single;
  if (one?.kind === "zone") {
    const z = zoneOf(scene, one.id);
    if (z && isPolygon(z)) {
      const v = hitVertex(z.points, x, y, tol);
      if (v >= 0) return { kind: "vertex", zone: z.id, index: v };
      const m = hitMidpoint(z.points, x, y, tol);
      if (m >= 0) return { kind: "mid", zone: z.id, edge: m };
      const e = hitEdge(z.points, x, y, tol / 2);
      if (e) return { kind: "edge", zone: z.id, edge: e.edge, point: e.point };
    }
  }
  if (one && hasHandles(scene, one)) {
    const f = frameOf(s, scene, one);
    if (f) {
      for (const h of boxHandles(f)) {
        if (Math.abs(h.x - x) <= tol && Math.abs(h.y - y) <= tol) return { kind: "handle", ref: one, handle: h.handle };
      }
    }
  }
  const zones = scene.zones ?? [];
  for (let i = zones.length - 1; i >= 0; i -= 1) {
    if (contains(zones[i], x, y)) return { kind: "object", ref: { kind: "zone", id: zones[i].id } };
  }
  const els = scene.elements ?? [];
  for (let i = els.length - 1; i >= 1; i -= 1) {
    const e = els[i];
    const selected = sel.objects.some((r) => r.kind === "element" && r.id === e.id);
    if (e.hidden && !selected) continue;
    const f = frameOf(s, scene, { kind: "element", id: e.id });
    if (f && x >= f.x && y >= f.y && x <= f.x + f.w && y <= f.y + f.h) return { kind: "object", ref: { kind: "element", id: e.id } };
  }
  return { kind: "empty" };
}

/**
 * The element under a point that a dropped file replaces: the top visible one, the screenshot of the scene aside (a file
 * dropped on the screenshot itself makes a new element; the screenshot is replaced from its menu).
 *
 * @param s - The document.
 * @param scene - The scene.
 * @param p - The point, scene pixels.
 * @returns The element id, or `null`.
 */
export function elementAt(s: Scenario, scene: Scene, p: Point): string | null {
  const els = scene.elements ?? [];
  for (let i = els.length - 1; i >= 1; i -= 1) {
    const e = els[i];
    if (e.hidden) continue;
    const f = frameOf(s, scene, { kind: "element", id: e.id });
    if (f && p[0] >= f.x && p[1] >= f.y && p[0] <= f.x + f.w && p[1] <= f.y + f.h) return e.id;
  }
  return null;
}

/**
 * The shift of the pointer since the press, rounded; Shift keeps the longer axis (decision 80).
 *
 * @param start - Where the drag began.
 * @param at - Where the pointer is.
 * @param shift - Whether Shift is held.
 * @returns The shift.
 */
function shiftOf(start: Point, at: Point, shift: boolean): [number, number] {
  const d: [number, number] = [Math.round(at[0] - start[0]), Math.round(at[1] - start[1])];
  return shift ? axisLock(d[0], d[1]) : d;
}

/**
 * The document a drag gives at a pointer position. A drag that changes nothing — the pointer back where it started,
 * the selection frame — gives `null`.
 *
 * @param drag - The drag.
 * @param s - The document before the drag.
 * @param device - The device.
 * @param scene - The scene.
 * @param at - The pointer, scene pixels.
 * @param shift - Whether Shift is held.
 * @returns The document, or `null`.
 */
export function dragDocument(drag: Drag, s: Scenario, device: string, scene: string, at: Point, shift: boolean): Scenario | null {
  switch (drag.kind) {
    case "move": {
      const [dx, dy] = shiftOf(drag.start, at, shift);
      return moveObjects(s, device, scene, drag.refs, dx, dy);
    }
    case "resize": {
      const [dx, dy] = shiftOf(drag.start, at, false);
      return setFrame(s, device, scene, drag.ref, resizeBox(drag.frame, drag.handle, dx, dy));
    }
    case "vertex": {
      const [dx, dy] = shiftOf(drag.start, at, shift);
      const [vx, vy] = drag.points[drag.index];
      return setZonePoints(s, device, scene, drag.zone, movePoint(drag.points, drag.index, vx + dx, vy + dy));
    }
    case "mid": {
      // A click on the middle of a side adds a vertex there; a drag takes the new vertex along.
      const mid = edgeMidpoint(drag.points, drag.edge);
      const [dx, dy] = shiftOf(drag.start, at, shift);
      return setZonePoints(s, device, scene, drag.zone, insertVertex(drag.points, drag.edge, [mid[0] + dx, mid[1] + dy]));
    }
    case "draw": {
      const b = normalizedBox(drag.start, at);
      if (b.w < MIN_SIZE || b.h < MIN_SIZE) return null;
      return addZone(s, device, scene, { shape: drag.shape, ...b })?.scenario ?? null;
    }
    default:
      return null;
  }
}

/**
 * The selection frame of a marquee drag.
 *
 * @param drag - The drag.
 * @param at - The pointer.
 * @returns The frame, or `null` for another drag.
 */
export function marqueeFrame(drag: Drag, at: Point): Box | null {
  return drag.kind === "marquee" ? normalizedBox(drag.start, at) : null;
}

/**
 * The frame of a zone on the canvas, for any shape.
 *
 * @param z - The zone.
 * @returns The frame.
 */
export const zoneFrame = (z: Zone): Box => boundsOf(z);

/** What the line over the canvas speaks about. */
export type StatusFact =
  | { kind: "drawing"; vertices: number }
  | { kind: "polygon"; vertices: number }
  | { kind: "vertex"; index: number; at: Point }
  | { kind: "vertexMin" }
  | { kind: "vertexMenu"; index: number }
  | { kind: "edgeMenu"; edge: number; vertices: number }
  | { kind: "objectMenu"; label: string }
  | { kind: "emptyMenu"; scene: string }
  /** An image of the window dragged over the canvas (card 12.2). */
  | { kind: "dropMedia"; scene: string }
  | { kind: "dropFile"; scene: string; element: string | null }
  /** A marquee drag: what the frame touches now (card 4.16). */
  | { kind: "marquee"; zones: number; elements: number };

/**
 * The line over the canvas, in the words of the accepted wireframe (cards 4.3, 4.7–4.10, 4.12–4.14).
 *
 * @param f - What it speaks about.
 * @returns The line.
 */
export function statusLine(f: StatusFact): string {
  switch (f.kind) {
    case "drawing":
      return `Вершин ${f.vertices} · чтобы замкнуть: двойной клик, Enter или клик по первой вершине · Esc — отменить`;
    case "polygon":
      return `Вершин ${f.vertices} · тяните вершину, с Shift — строго по горизонтали или вертикали; середина стороны — новая вершина · убрать вершину — Delete, двойной клик или «Удалить вершину» в меню по правому клику`;
    case "vertex":
      return `Вершина ${f.index + 1} · ${f.at[0]}, ${f.at[1]} · с Shift — строго по горизонтали или вертикали · стрелки — на 1 px, с Shift — на 10 px`;
    case "vertexMin":
      return "Вершин 3 · убрать вершину нельзя: у зоны не может быть меньше трёх вершин";
    case "vertexMenu":
      return `Вершина ${f.index + 1} · правый клик — меню вершины · Esc — закрыть меню`;
    case "edgeMenu":
      return `Сторона ${f.edge + 1}–${((f.edge + 1) % f.vertices) + 1} · правый клик — меню контура · Esc — закрыть меню`;
    case "objectMenu":
      return `${f.label} · правый клик — меню объекта · Esc — закрыть меню`;
    case "emptyMenu":
      return `Сцена «${f.scene}» · правый клик по пустому месту · Esc — закрыть меню`;
    case "dropMedia":
      return `Отпустите — изображение станет элементом сцены «${f.scene}» в точке отпускания`;
    case "marquee": {
      const parts = [
        f.zones ? plural(f.zones, ["зона", "зоны", "зон"]) : "",
        f.elements ? plural(f.elements, ["элемент", "элемента", "элементов"]) : "",
      ].filter(Boolean);
      return parts.length
        ? `Выделится: ${parts.join(", ")} · Shift — добавить к выделению · Esc — отменить`
        : "Рамка ничего не задевает · Esc — отменить";
    }
    case "dropFile":
      return f.element
        ? `Отпустите — изображение заменит элемент «${f.element}»`
        : `Отпустите — изображение станет элементом сцены «${f.scene}» в точке отпускания`;
    default:
      return "";
  }
}

/** The tip at a vertex that cannot be removed (card 4.9). */
export const VERTEX_MIN_TIP = "У зоны не может быть меньше трёх вершин";

/**
 * Whether a closing click lands on the first vertex of a polygon being drawn.
 *
 * @param draft - The vertices set so far.
 * @param p - The click.
 * @param tol - How far still counts.
 * @returns `true` when the click closes the figure.
 */
export function closesDraft(draft: Point[], p: Point, tol: number): boolean {
  return draft.length >= 3 && hitVertex([draft[0]], p[0], p[1], tol) === 0;
}
