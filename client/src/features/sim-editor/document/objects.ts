/**
 * @module features/sim-editor/document/objects
 * @description The edit commands of stage Э3 on the objects of one scene — zones and elements (plan Э3, decision
 * Э3-3; cards 3.13, 3.14, 4.2–4.15). Like the commands of Э2 every one is a pure function: it takes the document
 * and returns a new one, sharing what it did not change, or `null` when it does not apply.
 *
 * Coordinates are scene pixels, absolute, as format v3 stores them: a zone or a field place bound to an element
 * (`element`) keeps its own coordinates, the binding only makes it active while the element is visible
 * (exchange-format.md, section 5.2; engine). So that the buttons of a window still move with its picture (card
 * 4.6), moving an element moves the zones and field places bound to it by the same shift.
 *
 * The bottom element of a scene is its screenshot (card 4.15): no element goes below it, and it is neither raised
 * nor deleted from the menus — {@link isSceneShot} tells the menus so.
 *
 * Step 10 brings scrolling elements (cards 18.2, 18.4): a zone with `in` lies in the panorama of its element, in
 * panorama pixels. It is bound to that element as `element` binds a zone — deleted with it, listed among what goes with
 * it — but it does NOT move when the element moves: the frame moves over the scene, the panorama with it, and the zone's
 * coordinates in the panorama stay. The canvas shows such a zone where the frame puts it (`canvas/scroll-stage`).
 *
 * Stage Э4 brings the places of fields onto the canvas (decision Э4-7): a place is an object of the scene like a zone,
 * named by its field — a field stands on a scene at most once (decision 100) — so a copy of a place is refused on a
 * scene that already has the field.
 */
import type { Box, FieldPlacement, Scenario, Scene, SceneElement, Zone } from "@shared/sim/contract";
import type { Point } from "@shared/sim/geometry";
import { boundsOf } from "@shared/sim/geometry";
import { elementMediaIds } from "@shared/sim/scroll";
import { placeFrame, placeHasOwnFrame, shiftPlace } from "./place-geometry";
import { maxSerial, suffixedId } from "./ids";
import { ID_PATTERN } from "./scene-id";

/**
 * An object of a scene the canvas selects; a field place is named by its field, a console place by its console (stage
 * К2, card 17.15: a console stands on a scene at most once).
 */
export type ObjectRef =
  | { kind: "zone"; id: string } | { kind: "element"; id: string } | { kind: "field"; id: string } | { kind: "console"; id: string };

/** The result of a command that creates objects. */
export interface CreatedObjects {
  scenario: Scenario;
  created: ObjectRef[];
  /** Fields of the clipboard left out: they already stand on the scene (decision 100). */
  skipped?: string[];
}

/** The geometry of a new zone: a frame for a rectangle or an ellipse, the vertices for a polygon. */
export type NewZoneShape = ({ shape: "rect" | "ellipse" } & Box) | { shape: "polygon"; points: Point[] };

/** The four layer commands of an element (decision 120). */
export type LayerMove = "front" | "forward" | "backward" | "back";

/** How far a pasted or duplicated object is shifted from the original, scene pixels. */
export const PASTE_OFFSET = 10;

/** The title of a new zone: «Зона N» (card 4.3, problem 2). */
export const ZONE_TITLE = "Зона";

/**
 * Applies a change to one scene of a device.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param fn - Builds the new scene; `null` — the command does not apply.
 * @returns The new scenario or `null`.
 */
export function withSceneOf(s: Scenario, device: string, scene: string, fn: (x: Scene) => Scene | null): Scenario | null {
  const vi = s.variants.findIndex((v) => v.id === device);
  if (vi < 0) return null;
  const v = s.variants[vi];
  const si = v.scenes.findIndex((x) => x.id === scene);
  if (si < 0) return null;
  const next = fn(v.scenes[si]);
  if (!next) return null;
  const scenes = v.scenes.slice();
  scenes[si] = next;
  const variants = s.variants.slice();
  variants[vi] = { ...v, scenes };
  return { ...s, variants };
}

/**
 * Finds a scene.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @returns The scene or `undefined`.
 */
export function sceneOf(s: Scenario, device: string, scene: string): Scene | undefined {
  return s.variants.find((v) => v.id === device)?.scenes.find((x) => x.id === scene);
}

/**
 * Is the element the screenshot of its scene — the bottom layer?
 *
 * @param scene - The scene.
 * @param element - The element id.
 * @returns `true` for the first element of the scene.
 */
export function isSceneShot(scene: Scene, element: string): boolean {
  return scene.elements?.[0]?.id === element;
}

/**
 * Every zone id of the scenario: zone ids are unique within the scenario, references to them are `zone:<id>`.
 *
 * @param s - The scenario.
 * @returns The ids.
 */
function zoneIds(s: Scenario): Set<string> {
  return new Set(s.variants.flatMap((v) => v.scenes.flatMap((x) => (x.zones ?? []).map((z) => z.id))));
}

/**
 * A new zone id, `zone-N`, after the largest one of the scenario and of `extra`.
 *
 * @param s - The scenario.
 * @param extra - Ids issued in the same edit.
 * @returns The id.
 */
function nextZoneId(s: Scenario, extra: Iterable<string> = []): string {
  return `zone-${Math.max(maxSerial(zoneIds(s), "zone-"), maxSerial(extra, "zone-")) + 1}`;
}

/**
 * The title of the next new zone of a scene: «Зона N», N — the number the zone gets in the list, or the first
 * free one after it.
 *
 * @param scene - The scene.
 * @returns The title.
 */
export function nextZoneTitle(scene: Scene): string {
  const taken = new Set((scene.zones ?? []).map((z) => z.title));
  let n = (scene.zones?.length ?? 0) + 1;
  while (taken.has(`${ZONE_TITLE} ${n}`)) n += 1;
  return `${ZONE_TITLE} ${n}`;
}

/**
 * Builds a zone of the given geometry over the extras of another one.
 *
 * @param extras - Id, title, action, reactions and the rest.
 * @param g - The geometry.
 * @returns The zone.
 */
function zoneWith(extras: Omit<Zone, "shape" | "x" | "y" | "w" | "h" | "radius" | "points"> & { radius?: number }, g: NewZoneShape): Zone {
  const { radius, ...rest } = extras as Record<string, unknown> & { radius?: number };
  if (g.shape === "polygon") return { ...(rest as object), shape: "polygon", points: g.points.map((p) => [p[0], p[1]] as Point) } as Zone;
  if (g.shape === "ellipse") return { ...(rest as object), shape: "ellipse", x: g.x, y: g.y, w: g.w, h: g.h } as Zone;
  const zone = { ...(rest as object), x: g.x, y: g.y, w: g.w, h: g.h } as Zone;
  if (radius !== undefined) (zone as { radius?: number }).radius = radius;
  return zone;
}

/**
 * The extras of a zone, without its geometry.
 *
 * @param z - The zone.
 * @returns Everything but `shape`, `x`, `y`, `w`, `h`, `points` (a rectangle keeps `radius`).
 */
function extrasOf(z: Zone): Omit<Zone, "shape" | "x" | "y" | "w" | "h" | "points"> & { radius?: number } {
  const { shape: _s, x: _x, y: _y, w: _w, h: _h, points: _p, ...rest } = z as Zone & Partial<Box> & { points?: Point[] };
  return rest as Omit<Zone, "shape" | "x" | "y" | "w" | "h" | "points"> & { radius?: number };
}

/**
 * Adds a zone at the end of the scene's zones (cards 4.2, 4.3; decision Э3-7).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param g - The geometry of the zone.
 * @returns The new scenario and the new zone, or `null` for an unknown scene.
 */
export function addZone(s: Scenario, device: string, scene: string, g: NewZoneShape): CreatedObjects | null {
  const id = nextZoneId(s);
  const scenario = withSceneOf(s, device, scene, (x) => ({
    ...x, zones: [...(x.zones ?? []), zoneWith({ id, title: nextZoneTitle(x) }, g)],
  }));
  return scenario ? { scenario, created: [{ kind: "zone", id }] } : null;
}

/**
 * Adds an image of the gallery to a scene as the top element (cards 12.2, 4.13).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param media - The image id.
 * @param at - The top left corner, scene pixels.
 * @returns The new scenario and the new element, or `null` for an unknown scene or image.
 */
export function addElement(s: Scenario, device: string, scene: string, media: string, at: Point): CreatedObjects | null {
  if (!s.media.some((m) => m.id === media)) return null;
  let id = "";
  const scenario = withSceneOf(s, device, scene, (x) => {
    const taken = new Set((x.elements ?? []).map((e) => e.id));
    id = `el-${maxSerial(taken, "el-") + 1}`;
    return { ...x, elements: [...(x.elements ?? []), { id, media, x: Math.round(at[0]), y: Math.round(at[1]) }] };
  });
  return scenario ? { scenario, created: [{ kind: "element", id }] } : null;
}

/**
 * The frame of an object on its scene: a zone's bounds; an element's place, its size defaulting to its image's.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param ref - The object.
 * @returns The frame, or `undefined` when there is no such object.
 */
export function frameOf(s: Scenario, scene: Scene, ref: ObjectRef): Box | undefined {
  if (ref.kind === "console") {
    const c = scene.consoles?.find((x) => x.console === ref.id);
    return c ? { x: c.x, y: c.y, w: c.w, h: c.h } : undefined;
  }
  if (ref.kind === "field") {
    const p = scene.fields?.find((x) => x.field === ref.id);
    return p ? placeFrame(p) : undefined;
  }
  if (ref.kind === "zone") {
    const z = scene.zones?.find((x) => x.id === ref.id);
    return z ? boundsOf(z) : undefined;
  }
  const e = scene.elements?.find((x) => x.id === ref.id);
  if (!e) return undefined;
  const m = s.media.find((x) => x.id === e.media);
  return { x: e.x, y: e.y, w: e.w ?? m?.w ?? 0, h: e.h ?? m?.h ?? 0 };
}

/**
 * Shifts a zone.
 *
 * @param z - The zone.
 * @param dx - Along x.
 * @param dy - Along y.
 * @returns The moved zone.
 */
export function shiftZone(z: Zone, dx: number, dy: number): Zone {
  if (z.shape === "polygon") return { ...z, points: z.points.map(([x, y]) => [Math.round(x + dx), Math.round(y + dy)] as Point) };
  return { ...z, x: Math.round(z.x + dx), y: Math.round(z.y + dy) };
}

/**
 * Moves objects of a scene by one shift — a drag or an arrow key (decision 73). The zones and field places bound
 * to a moved element go with it, unless they are moved themselves.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param refs - The objects.
 * @param dx - Along x, scene pixels.
 * @param dy - Along y, scene pixels.
 * @returns The new scenario, or `null` when nothing moved.
 */
export function moveObjects(s: Scenario, device: string, scene: string, refs: readonly ObjectRef[], dx: number, dy: number): Scenario | null {
  if ((dx === 0 && dy === 0) || refs.length === 0) return null;
  return withSceneOf(s, device, scene, (x) => {
    const els = new Set(refs.filter((r) => r.kind === "element").map((r) => r.id));
    const zs = new Set(refs.filter((r) => r.kind === "zone").map((r) => r.id));
    const fs = new Set(refs.filter((r) => r.kind === "field").map((r) => r.id));
    const cs = new Set(refs.filter((r) => r.kind === "console").map((r) => r.id));
    let changed = false;
    const consoles = x.consoles?.map((c) => {
      if (!cs.has(c.console) && !(c.element !== undefined && els.has(c.element))) return c;
      changed = true;
      return { ...c, x: Math.round(c.x + dx), y: Math.round(c.y + dy) };
    });
    const zones = x.zones?.map((z) => {
      if (zs.has(z.id) || (z.element !== undefined && els.has(z.element))) {
        changed = true;
        return shiftZone(z, dx, dy);
      }
      return z;
    });
    const elements = x.elements?.map((e) => {
      if (!els.has(e.id)) return e;
      changed = true;
      return { ...e, x: Math.round(e.x + dx), y: Math.round(e.y + dy) };
    });
    const fields = x.fields?.map((p) => {
      if (!fs.has(p.field) && !(p.element !== undefined && els.has(p.element))) return p;
      changed = true;
      return shiftPlace(p, dx, dy);
    });
    if (!changed) return null;
    const next: Scene = { ...x };
    if (zones) next.zones = zones;
    if (elements) next.elements = elements;
    if (fields) next.fields = fields;
    if (consoles) next.consoles = consoles;
    return next;
  });
}

/**
 * Sets the frame of a rectangle or ellipse zone, of a console place, or of an element (the handles of card 4.2; the place and size of
 * card 4.4). A polygon has no frame: its vertices change with {@link setZonePoints}.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param ref - The object.
 * @param b - The new frame.
 * @returns The new scenario or `null`.
 */
export function setFrame(s: Scenario, device: string, scene: string, ref: ObjectRef, b: Box): Scenario | null {
  const f = { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) };
  if (f.w <= 0 || f.h <= 0) return null;
  return withSceneOf(s, device, scene, (x) => {
    if (ref.kind === "console") {
      const i = (x.consoles ?? []).findIndex((c) => c.console === ref.id);
      const c = x.consoles?.[i];
      if (!c || (c.x === f.x && c.y === f.y && c.w === f.w && c.h === f.h)) return null;
      const consoles = x.consoles!.slice();
      consoles[i] = { ...c, ...f };
      return { ...x, consoles };
    }
    if (ref.kind === "field") {
      const i = (x.fields ?? []).findIndex((p) => p.field === ref.id);
      const p = x.fields?.[i];
      if (!p || !placeHasOwnFrame(p)) return null;
      if (p.x === f.x && p.y === f.y && p.w === f.w && p.h === f.h) return null;
      const fields = x.fields!.slice();
      fields[i] = { ...p, ...f };
      return { ...x, fields };
    }
    if (ref.kind === "zone") {
      const i = (x.zones ?? []).findIndex((z) => z.id === ref.id);
      const z = x.zones?.[i];
      if (!z || z.shape === "polygon") return null;
      if (z.x === f.x && z.y === f.y && z.w === f.w && z.h === f.h) return null;
      const zones = x.zones!.slice();
      zones[i] = { ...z, ...f };
      return { ...x, zones };
    }
    const i = (x.elements ?? []).findIndex((e) => e.id === ref.id);
    const e = x.elements?.[i];
    if (!e) return null;
    if (e.x === f.x && e.y === f.y && e.w === f.w && e.h === f.h) return null;
    const elements = x.elements!.slice();
    elements[i] = { ...e, ...f };
    return { ...x, elements };
  });
}

/**
 * Applies a change to one zone of a scene.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param zone - The zone id.
 * @param fn - Builds the new zone; `null` — the command does not apply.
 * @returns The new scenario or `null`.
 */
function withZone(s: Scenario, device: string, scene: string, zone: string, fn: (z: Zone) => Zone | null): Scenario | null {
  return withSceneOf(s, device, scene, (x) => {
    const i = (x.zones ?? []).findIndex((z) => z.id === zone);
    if (i < 0) return null;
    const next = fn(x.zones![i]);
    if (!next) return null;
    const zones = x.zones!.slice();
    zones[i] = next;
    return { ...x, zones };
  });
}

/**
 * Applies a change to one element of a scene.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The element id.
 * @param fn - Builds the new element; `null` — the command does not apply.
 * @returns The new scenario or `null`.
 */
function withElement(s: Scenario, device: string, scene: string, element: string, fn: (e: SceneElement) => SceneElement | null): Scenario | null {
  return withSceneOf(s, device, scene, (x) => {
    const i = (x.elements ?? []).findIndex((e) => e.id === element);
    if (i < 0) return null;
    const next = fn(x.elements![i]);
    if (!next) return null;
    const elements = x.elements!.slice();
    elements[i] = next;
    return { ...x, elements };
  });
}

/**
 * Sets the vertices of a polygon zone (cards 4.7–4.10, 4.14). Fewer than three vertices do not apply; a crossing
 * or a degenerate outline is accepted and reported by the checks (decision 17).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param zone - The zone id.
 * @param points - The vertices.
 * @returns The new scenario or `null`.
 */
export function setZonePoints(s: Scenario, device: string, scene: string, zone: string, points: readonly Point[]): Scenario | null {
  if (points.length < 3) return null;
  return withZone(s, device, scene, zone, (z) => {
    if (z.shape !== "polygon") return null;
    const next = points.map((p) => [Math.round(p[0]), Math.round(p[1])] as Point);
    if (next.length === z.points.length && next.every((p, i) => p[0] === z.points[i][0] && p[1] === z.points[i][1])) return null;
    return { ...z, points: next };
  });
}

/**
 * Changes the shape of a zone (the «Форма» of card 4.2). Between a rectangle and an ellipse the frame stays; a
 * polygon becomes the four corners of the frame; a polygon turned into a frame takes its bounds.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param zone - The zone id.
 * @param shape - The new shape.
 * @returns The new scenario or `null` for the same shape.
 */
export function setZoneShape(s: Scenario, device: string, scene: string, zone: string, shape: "rect" | "ellipse" | "polygon"): Scenario | null {
  return withZone(s, device, scene, zone, (z) => {
    const current = z.shape ?? "rect";
    if (current === shape) return null;
    const b = boundsOf(z);
    const g: NewZoneShape = shape === "polygon"
      ? { shape, points: [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]] }
      : { shape, x: b.x, y: b.y, w: b.w, h: b.h };
    const extras = extrasOf(z);
    if (shape !== "rect") delete (extras as { radius?: number }).radius;
    return zoneWith(extras, g);
  });
}

/**
 * Sets the corner radius of a rectangle zone; 0 removes it.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param zone - The zone id.
 * @param radius - The radius, scene pixels.
 * @returns The new scenario or `null`.
 */
export function setZoneRadius(s: Scenario, device: string, scene: string, zone: string, radius: number): Scenario | null {
  const r = Math.max(0, Math.round(radius));
  return withZone(s, device, scene, zone, (z) => {
    if (z.shape === "polygon" || z.shape === "ellipse") return null;
    if ((z.radius ?? 0) === r) return null;
    const next = { ...z };
    if (r === 0) delete next.radius;
    else next.radius = r;
    return next;
  });
}

/**
 * Sets the plain properties of a zone the inspector edits: title, action, hint (card 4.2); the cost and the image in
 * focus (card 7.6, plan Э7, task 3). An empty string removes an optional property, `cost: null` returns the cost «как
 * в сценарии»; the action `click` is the default and is not stored. A negative cost is refused.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param zone - The zone id.
 * @param patch - The properties to set.
 * @returns The new scenario or `null` when nothing changes.
 */
export function setZoneProps(
  s: Scenario, device: string, scene: string, zone: string,
  patch: { title?: string; action?: Zone["action"]; hint?: string; cost?: number | null; focusMedia?: string },
): Scenario | null {
  if (patch.cost != null && !(Number.isFinite(patch.cost) && patch.cost >= 0)) return null;
  return withZone(s, device, scene, zone, (z) => {
    const next: Zone = { ...z };
    let changed = false;
    if (patch.title !== undefined) {
      const t = patch.title.trim();
      if (t && t !== z.title) { next.title = t; changed = true; }
    }
    if (patch.action !== undefined) {
      const a = patch.action === "click" ? undefined : patch.action;
      if (a !== z.action) {
        if (a === undefined) delete next.action;
        else next.action = a;
        changed = true;
      }
    }
    if (patch.hint !== undefined) {
      const h = patch.hint.trim() || undefined;
      if (h !== z.hint) {
        if (h === undefined) delete next.hint;
        else next.hint = h;
        changed = true;
      }
    }
    if (patch.cost !== undefined) {
      const c = patch.cost ?? undefined;
      if (c !== z.cost) {
        if (c === undefined) delete next.cost;
        else next.cost = c;
        changed = true;
      }
    }
    if (patch.focusMedia !== undefined) {
      const m = patch.focusMedia || undefined;
      if (m !== z.focusMedia) {
        if (m === undefined) delete next.focusMedia;
        else next.focusMedia = m;
        changed = true;
      }
    }
    return changed ? next : null;
  });
}

/**
 * Sets «Скрыто» of zones and elements (decision 75; cards 3.13, 3.14, 4.12).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param refs - The objects.
 * @param hidden - The new value.
 * @returns The new scenario or `null` when nothing changes.
 */
export function setHidden(s: Scenario, device: string, scene: string, refs: readonly ObjectRef[], hidden: boolean): Scenario | null {
  return withSceneOf(s, device, scene, (x) => {
    let changed = false;
    const flip = <T extends { id: string; hidden?: boolean }>(o: T, kind: ObjectRef["kind"]): T => {
      if (!refs.some((r) => r.kind === kind && r.id === o.id) || !!o.hidden === hidden) return o;
      changed = true;
      const next = { ...o };
      if (hidden) next.hidden = true;
      else delete next.hidden;
      return next;
    };
    const zones = x.zones?.map((z) => flip(z, "zone"));
    const elements = x.elements?.map((e) => flip(e, "element"));
    const fields = x.fields?.map((p) => {
      if (!refs.some((r) => r.kind === "field" && r.id === p.field) || !!p.hidden === hidden) return p;
      changed = true;
      const next = { ...p };
      if (hidden) next.hidden = true;
      else delete next.hidden;
      return next;
    });
    const consoles = x.consoles?.map((c) => {
      if (!refs.some((r) => r.kind === "console" && r.id === c.console) || !!c.hidden === hidden) return c;
      changed = true;
      const next = { ...c };
      if (hidden) next.hidden = true;
      else delete next.hidden;
      return next;
    });
    if (!changed) return null;
    return { ...x, ...(zones ? { zones } : {}), ...(elements ? { elements } : {}), ...(fields ? { fields } : {}), ...(consoles ? { consoles } : {}) };
  });
}

/**
 * Sets «Тень» of an element (decision 109).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The element id.
 * @param shadow - The new value.
 * @returns The new scenario or `null`.
 */
export function setShadow(s: Scenario, device: string, scene: string, element: string, shadow: boolean): Scenario | null {
  return withElement(s, device, scene, element, (e) => {
    if (!!e.shadow === shadow) return null;
    const next = { ...e };
    if (shadow) next.shadow = true;
    else delete next.shadow;
    return next;
  });
}

/**
 * Puts another image of the gallery into an element (cards 12.11, 12.17). `frame` sets the place and size when the
 * image is fitted with margins or cropped (card 12.12); without it the place stays and the size follows the image.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The element id.
 * @param media - The image id.
 * @param frame - The place and size, if the image is fitted.
 * @returns The new scenario or `null`.
 */
export function replaceElementMedia(s: Scenario, device: string, scene: string, element: string, media: string, frame?: Box): Scenario | null {
  if (!s.media.some((m) => m.id === media)) return null;
  return withElement(s, device, scene, element, (e) => {
    if (e.media === media && !frame) return null;
    const next: SceneElement = { ...e, media };
    delete next.w;
    delete next.h;
    // One image in place of a panorama makes the element a plain one again.
    delete next.scroll;
    delete next.tiles;
    delete next.start;
    if (frame) Object.assign(next, { x: Math.round(frame.x), y: Math.round(frame.y), w: Math.round(frame.w), h: Math.round(frame.h) });
    return next;
  });
}

/**
 * Which layer commands an element has (decision 120): the screenshot moves nowhere, nothing goes below it.
 *
 * @param scene - The scene.
 * @param element - The element id.
 * @returns The four commands and whether each applies.
 */
export function layerMoves(scene: Scene, element: string): Record<LayerMove, boolean> {
  const list = scene.elements ?? [];
  const i = list.findIndex((e) => e.id === element);
  const movable = i > 0;
  const top = i === list.length - 1;
  const aboveShot = i === 1;
  return { front: movable && !top, forward: movable && !top, backward: movable && !aboveShot, back: movable && !aboveShot };
}

/**
 * Moves an element through the layers (decision 120; cards 3.14, 4.15): one step up or down, or to the top or
 * the bottom just above the screenshot.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The element id.
 * @param move - The command.
 * @returns The new scenario or `null` when it does not apply.
 */
export function moveLayer(s: Scenario, device: string, scene: string, element: string, move: LayerMove): Scenario | null {
  return withSceneOf(s, device, scene, (x) => {
    if (!layerMoves(x, element)[move]) return null;
    const list = x.elements!.slice();
    const i = list.findIndex((e) => e.id === element);
    const [e] = list.splice(i, 1);
    const to = move === "front" ? list.length : move === "back" ? 1 : move === "forward" ? i + 1 : i - 1;
    list.splice(to, 0, e);
    return { ...x, elements: list };
  });
}

/**
 * Moves a zone one place up or down in the list of zones (card 3.13): where zones overlap, the first one wins.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param zone - The zone id.
 * @param dir - `-1` up, `1` down.
 * @returns The new scenario or `null` at the edge.
 */
export function moveZoneInList(s: Scenario, device: string, scene: string, zone: string, dir: -1 | 1): Scenario | null {
  return withSceneOf(s, device, scene, (x) => {
    const list = (x.zones ?? []).slice();
    const i = list.findIndex((z) => z.id === zone);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return null;
    [list[i], list[j]] = [list[j], list[i]];
    return { ...x, zones: list };
  });
}

/**
 * Binds a zone to an element of its scene, or unbinds it (`undefined` — «Сцене»; card 4.6). The zone keeps its
 * place.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param zone - The zone id.
 * @param element - The element id or `undefined`.
 * @returns The new scenario or `null`.
 */
export function bindZone(s: Scenario, device: string, scene: string, zone: string, element: string | undefined): Scenario | null {
  const sc = sceneOf(s, device, scene);
  if (element !== undefined && !(sc?.elements ?? []).some((e) => e.id === element)) return null;
  return withZone(s, device, scene, zone, (z) => {
    if (z.element === element) return null;
    const next = { ...z };
    if (element === undefined) delete next.element;
    else next.element = element;
    return next;
  });
}

/**
 * Binds a field place to an element of its scene, or unbinds it (card 3.15, «Привязать к элементу ▸»).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @param element - The element id or `undefined`.
 * @returns The new scenario or `null`.
 */
export function bindField(s: Scenario, device: string, scene: string, field: string, element: string | undefined): Scenario | null {
  return withSceneOf(s, device, scene, (x) => {
    if (element !== undefined && !(x.elements ?? []).some((e) => e.id === element)) return null;
    const i = (x.fields ?? []).findIndex((p) => p.field === field);
    const p = x.fields?.[i];
    if (!p || p.element === element) return null;
    const next = { ...p };
    if (element === undefined) delete next.element;
    else next.element = element;
    const fields = x.fields!.slice();
    fields[i] = next;
    return { ...x, fields };
  });
}

/**
 * What goes with an element when it is deleted (decision 77; card 4.11): the zones and field places bound to it.
 *
 * @param scene - The scene.
 * @param element - The element id.
 * @returns Their ids and field names.
 */
export function boundTo(scene: Scene, element: string): { zones: Zone[]; fields: FieldPlacement[] } {
  return {
    zones: (scene.zones ?? []).filter((z) => z.element === element || z.in === element),
    fields: (scene.fields ?? []).filter((p) => p.element === element),
  };
}

/**
 * Deletes zones and elements of a scene; an element takes its bound zones and field places with it (decision 77).
 * References to them elsewhere stay and are reported by the checks, as after deleting a scene. The confirmation of
 * card 4.11 belongs to the window.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param refs - The objects.
 * @returns The new scenario or `null` when nothing was deleted.
 */
export function deleteObjects(s: Scenario, device: string, scene: string, refs: readonly ObjectRef[]): Scenario | null {
  return withSceneOf(s, device, scene, (x) => {
    const els = new Set(refs.filter((r) => r.kind === "element").map((r) => r.id));
    const zs = new Set(refs.filter((r) => r.kind === "zone").map((r) => r.id));
    const fs = new Set(refs.filter((r) => r.kind === "field").map((r) => r.id));
    const zones = (x.zones ?? []).filter((z) => !zs.has(z.id) && !(z.element !== undefined && els.has(z.element))
      && !(z.in !== undefined && els.has(z.in)));
    const elements = (x.elements ?? []).filter((e) => !els.has(e.id));
    const fields = (x.fields ?? []).filter((p) => !fs.has(p.field) && !(p.element !== undefined && els.has(p.element)));
    // A console place leaves the scene; the console itself stays in the scenario (card 17.15).
    const cs = new Set(refs.filter((r) => r.kind === "console").map((r) => r.id));
    const consoles = (x.consoles ?? []).filter((c) => !cs.has(c.console) && !(c.element !== undefined && els.has(c.element)));
    if (zones.length === (x.zones ?? []).length && elements.length === (x.elements ?? []).length && fields.length === (x.fields ?? []).length
      && consoles.length === (x.consoles ?? []).length) return null;
    const next: Scene = { ...x };
    if (x.zones) next.zones = zones;
    if (x.elements) next.elements = elements;
    if (x.fields) next.fields = fields;
    if (x.consoles) {
      if (consoles.length) next.consoles = consoles;
      else delete next.consoles;
    }
    return next;
  });
}

/** Keys whose value names an element by its bare id. */
const ELEMENT_KEYS = new Set(["show", "hide", "toggle", "visible", "hidden", "element", "in"]);

/**
 * Replaces references to zones and elements inside a part of a scene: `zone:<id>` anywhere, a bare zone id in
 * `drop`, a bare element id in `show`, `hide`, `toggle`, `visible`, `hidden`, `element` and `in`, `element:<id>` in the
 * targets of a context menu.
 *
 * @param value - The part.
 * @param zones - Old zone id to new.
 * @param elements - Old element id to new.
 * @param key - The key the value sits under.
 * @returns The part with references replaced, and how many were replaced.
 */
export function remapRefs(
  value: unknown, zones: ReadonlyMap<string, string>, elements: ReadonlyMap<string, string>, key = "",
): { value: unknown; count: number } {
  if (typeof value === "string") {
    if (value.startsWith("zone:") && zones.has(value.slice(5))) return { value: `zone:${zones.get(value.slice(5))}`, count: 1 };
    if (value.startsWith("element:") && elements.has(value.slice(8))) return { value: `element:${elements.get(value.slice(8))}`, count: 1 };
    if (key === "drop" && zones.has(value)) return { value: zones.get(value)!, count: 1 };
    if (ELEMENT_KEYS.has(key) && elements.has(value)) return { value: elements.get(value)!, count: 1 };
    return { value, count: 0 };
  }
  if (Array.isArray(value)) {
    let count = 0;
    const out = value.map((v) => {
      const r = remapRefs(v, zones, elements, key);
      count += r.count;
      return r.value;
    });
    return { value: out, count };
  }
  if (value && typeof value === "object") {
    let count = 0;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const r = remapRefs(v, zones, elements, k);
      count += r.count;
      out[k] = r.value;
    }
    // The rows of a context menu are keyed by their zones (decision 111): a renamed zone takes its row along.
    if (typeof out.menu === "string" && out.rows && typeof out.rows === "object" && !Array.isArray(out.rows)) {
      const rows = out.rows as Record<string, unknown>;
      if (Object.keys(rows).some((z) => zones.has(z))) {
        out.rows = Object.fromEntries(Object.entries(rows).map(([z, own]) => {
          if (zones.has(z)) count += 1;
          return [zones.get(z) ?? z, own];
        }));
      }
    }
    return { value: out, count };
  }
  return { value, count: 0 };
}

/**
 * Renames an element (card 3.14, «Переименовать»): the id is unique within the scene; the zones and field places
 * bound to it and every reference to it in the scene follow.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The element id.
 * @param id - The new id.
 * @returns The new scenario, or `null` for an empty, the same, a taken or a malformed id.
 */
export function renameElement(s: Scenario, device: string, scene: string, element: string, id: string): Scenario | null {
  const next = id.trim();
  if (!next || next === element || !ID_PATTERN.test(next)) return null;
  return withSceneOf(s, device, scene, (x) => {
    const list = x.elements ?? [];
    if (!list.some((e) => e.id === element) || list.some((e) => e.id === next)) return null;
    const map = new Map([[element, next]]);
    const remapped = remapRefs({ ...x, elements: list.map((e) => (e.id === element ? { ...e, id: next } : e)) }, new Map(), map).value as Scene;
    return { ...remapped, id: x.id };
  });
}

/** What the clipboard of objects holds: copies of zones, elements and field places of one scene (decision Э3-5). */
export interface ObjectClipboard {
  zones: Zone[];
  elements: SceneElement[];
  /** Places of fields; absent in a clipboard without them. */
  fields?: FieldPlacement[];
  /**
   * Where the panorama of a scrolling element starts on the source scene, by element id (step 10): a zone copied with
   * `in` but without its element is pasted there in scene pixels when the target scene has no such scrolling element.
   */
  hosts?: Record<string, [number, number]>;
}

/**
 * Copies objects of a scene for «Копировать» and «Вырезать». A zone bound to an element that is not copied loses
 * the binding in the copy: it is bound again only together with its element.
 *
 * @param scene - The scene.
 * @param refs - The objects.
 * @returns The clipboard, or `null` when none of the objects exists.
 */
export function copyObjects(scene: Scene, refs: readonly ObjectRef[]): ObjectClipboard | null {
  const els = new Set(refs.filter((r) => r.kind === "element").map((r) => r.id));
  const zs = new Set(refs.filter((r) => r.kind === "zone").map((r) => r.id));
  const elements = (scene.elements ?? []).filter((e) => els.has(e.id)).map((e) => structuredClone(e));
  const hosts: Record<string, [number, number]> = {};
  const zones = (scene.zones ?? []).filter((z) => zs.has(z.id)).map((z) => {
    const copy = structuredClone(z);
    if (copy.element !== undefined && !els.has(copy.element)) delete copy.element;
    const host = copy.in !== undefined && !els.has(copy.in) ? scene.elements?.find((e) => e.id === copy.in) : undefined;
    if (host) hosts[host.id] = hostOrigin(host);
    return copy;
  });
  const fs = new Set(refs.filter((r) => r.kind === "field").map((r) => r.id));
  const fields = (scene.fields ?? []).filter((p) => fs.has(p.field)).map((p) => {
    const copy = structuredClone(p);
    if (copy.element !== undefined && !els.has(copy.element)) delete copy.element;
    return copy;
  });
  if (zones.length + elements.length + fields.length === 0) return null;
  const clip: ObjectClipboard = fields.length ? { zones, elements, fields } : { zones, elements };
  if (Object.keys(hosts).length) clip.hosts = hosts;
  return clip;
}

/**
 * Where the panorama of a scrolling element starts on the scene at its first position (`start`): the shift from
 * panorama to scene pixels.
 *
 * @param e - The element.
 * @returns The shift.
 */
function hostOrigin(e: SceneElement): [number, number] {
  const start = e.start ?? 0;
  return e.scroll === "x" ? [e.x - start, e.y] : [e.x, e.y - start];
}

/**
 * The fields of a clipboard that already stand on a scene: a paste leaves them out (decision 100, card 5.4).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param clip - The clipboard.
 * @returns The field ids.
 */
export function fieldsAlreadyOn(s: Scenario, device: string, scene: string, clip: ObjectClipboard): string[] {
  const here = new Set((sceneOf(s, device, scene)?.fields ?? []).map((p) => p.field));
  return (clip.fields ?? []).map((p) => p.field).filter((f) => here.has(f));
}

/**
 * Puts the clipboard into a scene (decision Э3-5): copies get new ids — zones `zone-N`, elements the next free
 * `<id>-N` of the scene — are shifted by `offset`, and the references inside the copies follow the copies. Elements
 * go on top, zones to the end of the list.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The target scene id.
 * @param clip - The clipboard.
 * @param offset - The shift, scene pixels.
 * @returns The new scenario and the new objects, or `null`.
 */
export function pasteObjects(s: Scenario, device: string, scene: string, clip: ObjectClipboard, offset = PASTE_OFFSET): CreatedObjects | null {
  const created: ObjectRef[] = [];
  const skipped = fieldsAlreadyOn(s, device, scene, clip);
  const scenario = withSceneOf(s, device, scene, (x) => {
    const elIds = new Set((x.elements ?? []).map((e) => e.id));
    const elMap = new Map<string, string>();
    for (const e of clip.elements) {
      const ids = elementMediaIds(e);
      if (!ids.length || !ids.every((m) => s.media.some((x) => x.id === m))) continue;
      const id = elIds.has(e.id) ? suffixedId(e.id, elIds) : e.id;
      elIds.add(id);
      elMap.set(e.id, id);
    }
    const issued: string[] = [];
    const zMap = new Map<string, string>();
    for (const z of clip.zones) {
      const id = nextZoneId(s, issued);
      issued.push(id);
      zMap.set(z.id, id);
    }
    const elements = clip.elements.filter((e) => elMap.has(e.id)).map((e) => {
      const copy = remapRefs(e, zMap, elMap).value as SceneElement;
      created.push({ kind: "element", id: elMap.get(e.id)! });
      return { ...copy, id: elMap.get(e.id)!, x: e.x + offset, y: e.y + offset };
    });
    const zones = clip.zones.map((z) => {
      let copy = remapRefs(z, zMap, elMap).value as Zone;
      if (copy.element !== undefined && !elMap.has(z.element!)) delete copy.element;
      // A zone of a panorama goes into the same panorama of the target scene; without one it lands where the panorama
      // stood on the source scene, a zone of the scene.
      if (z.in !== undefined && !elMap.has(z.in) && !(x.elements ?? []).some((e) => e.id === z.in && e.scroll !== undefined)) {
        const [hx, hy] = clip.hosts?.[z.in] ?? [0, 0];
        copy = shiftZone(copy, hx, hy);
        delete copy.in;
      }
      created.push({ kind: "zone", id: zMap.get(z.id)! });
      // A zone pasted with its panorama keeps its place in it: the copy of the element is what is shifted.
      const along = z.in !== undefined && elMap.has(z.in) ? 0 : offset;
      return { ...shiftZone(copy, along, along), id: zMap.get(z.id)! };
    });
    const known = new Set((s.fields ?? []).map((f) => f.id));
    const fields = (clip.fields ?? []).filter((p) => known.has(p.field) && !skipped.includes(p.field)).map((p) => {
      const copy = remapRefs(p, zMap, elMap).value as FieldPlacement;
      if (copy.element !== undefined && !elMap.has(p.element!)) delete copy.element;
      created.push({ kind: "field", id: p.field });
      return shiftPlace(copy, offset, offset);
    });
    if (zones.length + elements.length + fields.length === 0) return null;
    const next: Scene = { ...x, elements: [...(x.elements ?? []), ...elements], zones: [...(x.zones ?? []), ...zones] };
    if (fields.length) next.fields = [...(x.fields ?? []), ...fields];
    return next;
  });
  return scenario ? { scenario, created, ...(skipped.length ? { skipped } : {}) } : null;
}

/**
 * «Дублировать» (Ctrl+D): a copy of the objects in the same scene, shifted by {@link PASTE_OFFSET}.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param refs - The objects.
 * @returns The new scenario and the copies, or `null`.
 */
export function duplicateObjects(s: Scenario, device: string, scene: string, refs: readonly ObjectRef[]): CreatedObjects | null {
  const sc = sceneOf(s, device, scene);
  const clip = sc ? copyObjects(sc, refs) : null;
  return clip ? pasteObjects(s, device, scene, clip) : null;
}

/**
 * The objects of a scene that a selection frame touches (decision Э3-4), in drawing order: elements above the
 * screenshot, then field places, then zones.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param frame - The selection frame.
 * @param intersects - Whether two frames overlap.
 * @returns The objects.
 */
export function objectsInFrame(s: Scenario, scene: Scene, frame: Box, intersects: (a: Box, b: Box) => boolean): ObjectRef[] {
  const out: ObjectRef[] = [];
  (scene.elements ?? []).forEach((e, i) => {
    if (i === 0) return;
    const b = frameOf(s, scene, { kind: "element", id: e.id });
    if (b && intersects(b, frame)) out.push({ kind: "element", id: e.id });
  });
  for (const p of scene.fields ?? []) {
    const b = placeFrame(p);
    if (b && intersects(b, frame)) out.push({ kind: "field", id: p.field });
  }
  for (const c of scene.consoles ?? []) if (intersects({ x: c.x, y: c.y, w: c.w, h: c.h }, frame)) out.push({ kind: "console", id: c.console });
  for (const z of scene.zones ?? []) if (intersects(boundsOf(z), frame)) out.push({ kind: "zone", id: z.id });
  return out;
}
