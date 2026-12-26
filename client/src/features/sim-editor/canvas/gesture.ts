/**
 * @module features/sim-editor/canvas/gesture
 * @description What the pointer does on the canvas of a scene (plan Э3, tasks 3–6; cards 4.2–4.4, 4.7–4.10, 4.12–4.14),
 * without the DOM: what lies under a point (`hitAt`), and how a drag turns into a document — moving the selected
 * objects, resizing a frame by a handle, dragging a vertex or the middle of a side, drawing a zone (`dragDocument`).
 * The window shows each frame of a drag as a preview and records the release as one edit (decision Э3-3); the line
 * over the canvas says what the author can do now (`statusLine`, the texts of the accepted wireframe).
 *
 * Stage Э4 adds the places of fields (decision Э4-7; cards 5.4–5.8): a place is hit by its frame, an option of a
 * choice by its mark or hit area; the selected place of a check box or a choice has handles on the mark and the hit
 * area of its current option, a list on the current row of its open list. The tool «Место поля» draws a frame for
 * the field pick.
 */
import type { Box, Scenario, Scene, Zone } from "@shared/sim/contract";
import { boundsOf, contains, type Point } from "@shared/sim/geometry";
import { addZone, frameOf, isSceneShot, moveObjects, setFrame, setZonePoints, type ObjectRef } from "../document/objects";
import { setPlacePart } from "../document/fields";
import { hiddenWithOwner, isPlaceCovered, placeStacking } from "./field-stack";
import { boxOf, partFrame, placeFrame, placeHasOwnFrame, type PlacePart } from "../document/place-geometry";
import {
  axisLock, boxHandles, edgeMidpoint, hitEdge, hitMidpoint, hitVertex, insertVertex, movePoint, normalizedBox, resizeBox,
  MIN_SIZE, type Handle,
} from "./geometry";
import { plural } from "../window/save-status";

/** A tool of the canvas (decisions Э3-7, Э4-7). */
export type CanvasTool = "select" | "rect" | "ellipse" | "polygon" | "field";

/** What lies under a point of the canvas. */
export type Hit =
  | { kind: "vertex"; zone: string; index: number }
  | { kind: "mid"; zone: string; edge: number }
  | { kind: "handle"; ref: ObjectRef; handle: Handle }
  /** A handle of a part of the selected field place: a mark, a hit area, a row of the open list. */
  | { kind: "part"; field: string; part: PlacePart; handle: Handle }
  | { kind: "edge"; zone: string; edge: number; point: Point }
  /** An object; on a choice place also the option under the point. */
  | { kind: "object"; ref: ObjectRef; option?: string }
  | { kind: "empty" };

/** A drag in progress, from the press of the button to its release. */
export type Drag =
  | { kind: "move"; refs: ObjectRef[]; start: Point }
  | { kind: "resize"; ref: ObjectRef; handle: Handle; frame: Box; start: Point }
  | { kind: "vertex"; zone: string; index: number; points: Point[]; start: Point }
  | { kind: "mid"; zone: string; edge: number; points: Point[]; start: Point }
  | { kind: "draw"; shape: "rect" | "ellipse"; start: Point }
  | { kind: "part"; field: string; part: PlacePart; handle: Handle; frame: Box; start: Point }
  /** The tool «Место поля»: the frame of a new place, for the field pick (card 5.8). */
  | { kind: "drawField"; start: Point }
  | { kind: "marquee"; start: Point; add: boolean };

/** The objects of the scene the window has selected. */
export interface CanvasSelection {
  /** Every selected object of this scene, the primary last. */
  objects: ObjectRef[];
  /** The one selected object, when exactly one is selected. */
  single: ObjectRef | null;
  /** The current option of the one selected choice place: its frames have the handles (card 5.5). */
  option?: string | null;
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
 * Whether an object can be resized by handles: a rectangle or ellipse zone, a console place, an element other than the
 * screenshot.
 *
 * @param scene - The scene.
 * @param ref - The object.
 * @returns `true` when the frame has handles.
 */
export function hasHandles(scene: Scene, ref: ObjectRef): boolean {
  if (ref.kind === "console") return (scene.consoles ?? []).some((c) => c.console === ref.id);
  if (ref.kind === "field") {
    const p = scene.fields?.find((x) => x.field === ref.id);
    return !!p && placeHasOwnFrame(p);
  }
  if (ref.kind === "zone") {
    const z = zoneOf(scene, ref.id);
    return !!z && !isPolygon(z);
  }
  return !isSceneShot(scene, ref.id) && (scene.elements ?? []).some((e) => e.id === ref.id);
}

/**
 * Is a scene point inside the frame of an element (a scrolling one, step 10)?
 *
 * @param scene - The scene.
 * @param element - The element id.
 * @param x - Scene x.
 * @param y - Scene y.
 * @returns `true` inside the frame.
 */
function inFrameOf(scene: Scene, element: string, x: number, y: number): boolean {
  const e = scene.elements?.find((el) => el.id === element);
  return !!e && e.w !== undefined && e.h !== undefined && x >= e.x && y >= e.y && x <= e.x + e.w && y <= e.y + e.h;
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
export function hitAt(s: Scenario, scene: Scene, p: Point, tol: number, sel: CanvasSelection, fields = true): Hit {
  const [x, y] = p;
  const one = sel.single;
  if (one?.kind === "field" && fields) {
    const place = scene.fields?.find((f) => f.field === one.id);
    for (const part of place ? editedParts(place, sel.option ?? null) : []) {
      const r = partFrame(place!, part);
      if (!r) continue;
      for (const h of boxHandles(boxOf(r))) {
        if (Math.abs(h.x - x) <= tol && Math.abs(h.y - y) <= tol) return { kind: "part", field: one.id, part, handle: h.handle };
      }
    }
  }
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
  const isSelected = (r: ObjectRef) => sel.objects.some((o) => o.kind === r.kind && o.id === r.id);
  const zones = scene.zones ?? [];
  for (let i = zones.length - 1; i >= 0; i -= 1) {
    const ref: ObjectRef = { kind: "zone", id: zones[i].id };
    // A zone of a hidden element is hidden with it (decision 58): the click passes it, as in the player.
    if (hiddenWithOwner(scene, zones[i].in ?? zones[i].element, ref, isSelected)) continue;
    // A zone inside a panorama (step 10) is taken by its part the frame shows, as in the player.
    if (zones[i].in !== undefined && !inFrameOf(scene, zones[i].in!, x, y)) continue;
    if (contains(zones[i], x, y)) return { kind: "object", ref };
  }
  const places = fields ? scene.fields ?? [] : [];
  for (let i = places.length - 1; i >= 0; i -= 1) {
    const f = places[i];
    const within = (r: readonly number[] | undefined) => !!r && x >= r[0] && y >= r[1] && x <= r[0] + r[2] && y <= r[1] + r[3];
    const ref: ObjectRef = { kind: "field", id: f.field };
    const selected = sel.objects.some((r) => r.kind === "field" && r.id === f.field);
    // A place under a dialog, on a hidden form or bound to a hidden element is out of the participant's sight: the
    // click goes to what lies over it, as in the player. It is still taken while selected (from the tree), to be moved
    // or resized.
    if (!selected && (isPlaceCovered(placeStacking(s, scene, f, isSelected)) || hiddenWithOwner(scene, f.element, ref, isSelected))) continue;
    if (f.view === "list" && selected) {
      const row = f.list?.rows.find((r) => within([r.x, r.y, r.w, r.h]));
      if (row) return { kind: "object", ref, option: row.value };
      if (f.list && within([f.list.x, f.list.y, f.list.w ?? 0, f.list.h ?? 0])) return { kind: "object", ref };
    }
    const opt = f.view !== "list" ? f.options?.find((o) => within(o.mark) || within(o.hit)) : undefined;
    if (opt) return { kind: "object", ref, option: opt.value };
    if (f.view !== "list" && (within(f.mark) || within(f.hit))) return { kind: "object", ref };
    if ((f.view === "list" || !f.options?.length) && !f.mark && placeHasOwnFrame(f)) {
      const b = placeFrame(f)!;
      if (within([b.x, b.y, b.w, b.h])) return { kind: "object", ref };
    }
  }
  // Console windows lie over the elements, under the zones and field places (card 17.15); a hidden one is hit only
  // while it is selected, as a hidden element is.
  const cons = scene.consoles ?? [];
  for (let i = cons.length - 1; i >= 0; i -= 1) {
    const c = cons[i];
    if (c.hidden && !sel.objects.some((r) => r.kind === "console" && r.id === c.console)) continue;
    if (x >= c.x && y >= c.y && x <= c.x + c.w && y <= c.y + c.h) return { kind: "object", ref: { kind: "console", id: c.console } };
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
 * The parts of the selected field place that have handles: the mark and the hit area of a check box, of the current
 * option of a choice (the first when none is chosen), the current row of an open list.
 *
 * @param p - The place.
 * @param option - The current option.
 * @returns The parts.
 */
export function editedParts(p: NonNullable<Scene["fields"]>[number], option: string | null): PlacePart[] {
  if (p.view === "list") {
    const rows = p.list?.rows ?? [];
    const cur = rows.find((r) => r.value === option) ?? rows[0];
    return cur ? [{ which: "row", option: cur.value }] : [];
  }
  if (p.options?.length) {
    const cur = p.options.find((o) => o.value === option) ?? p.options[0];
    return [{ which: "mark", option: cur.value }, { which: "hit", option: cur.value }];
  }
  if (p.mark && p.hit) return [{ which: "mark" }, { which: "hit" }];
  return [];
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
    case "part": {
      const [dx, dy] = shiftOf(drag.start, at, false);
      return setPlacePart(s, device, scene, drag.field, drag.part, resizeBox(drag.frame, drag.handle, dx, dy));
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
  /** A file that may be a pass recording dragged over the canvas (card 19.3). */
  | { kind: "dropRecording" }
  /** A marquee drag: what the frame touches now (card 4.16). */
  | { kind: "marquee"; zones: number; elements: number; fields?: number; consoles?: number }
  /** The one selected object is a console place (card 17.15). */
  | { kind: "consolePlace" }
  /** A console is selected: the canvas shows a scene it stands on (card 17.1); `scenes` — its scenes on the device. */
  | { kind: "consoleScenes"; console: string; scenes: string[] }
  /** The frame of a new field place being drawn, or waiting for its field (card 5.8). */
  | { kind: "fieldFrame"; w: number; h: number }
  /** «Записать» of a key binding waits for the combination (card 7.10). */
  | { kind: "keyRecord" };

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
        f.fields ? plural(f.fields, ["место поля", "места полей", "мест полей"]) : "",
        f.consoles ? plural(f.consoles, ["место консоли", "места консолей", "мест консолей"]) : "",
      ].filter(Boolean);
      return parts.length
        ? `Выделится: ${parts.join(", ")} · Shift — добавить к выделению · Esc — отменить`
        : "Рамка ничего не задевает · Esc — отменить";
    }
    case "fieldFrame":
      return `Место поля · ${f.w} × ${f.h}`;
    case "consolePlace":
      return "Выделено место консоли · тяните — сдвинуть · маркеры — размер · стрелки — 1 px, Shift — 10 px";
    case "consoleScenes":
      return f.scenes.length
        ? `Консоль «${f.console}» стоит на ${plural(f.scenes.length, ["сцене", "сценах", "сценах"])}: ${f.scenes.join(", ")}`
        : `Консоль «${f.console}» не стоит ни на одной сцене устройства`;
    case "keyRecord":
      return "Нажмите сочетание · клик мимо или «Отмена» — оставить прежнее";
    case "dropFile":
      return f.element
        ? `Отпустите — изображение заменит элемент «${f.element}»`
        : `Отпустите — изображение станет элементом сцены «${f.scene}» в точке отпускания`;
    case "dropRecording":
      return "Перетаскивание файла записи прохода на холст";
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
