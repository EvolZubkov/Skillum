/**
 * @module features/sim-editor/document/scroll-objects
 * @description The edit commands of step 10 on scrolling elements and the zones inside them (cards 18.1–18.4,
 * `docs/specs/sim-scenario/editor-screens.md`, section 18; `exchange-format.md`, section 5.2). Pure, like the other
 * commands of the editor: each takes the document and returns a new one, or `null` when it does not apply.
 *
 * A scrolling element has `scroll` and `tiles` instead of `media`; its `x, y, w, h` are the frame. A zone with `in`
 * lies in the panorama of the element, in panorama pixels. Where such a zone stands on the scene depends on the scroll
 * position, which in the editor is a view, not data: the commands that move a zone between the scene and a panorama take
 * the position the canvas shows.
 */
import type { Box, Scenario, Scene, SceneElement, ScrollAxis, Zone } from "@shared/sim/contract";
import { boundsOf } from "@shared/sim/geometry";
import { isScrolling, type ScrollingElement } from "@shared/sim/scroll";
import { addMedia } from "../gallery/media-model";
import type { Screenshot } from "./commands";
import { maxSerial } from "./ids";
import { sceneOf, shiftZone, withSceneOf, type CreatedObjects } from "./objects";
import { shotSize } from "./scenario-props";

/** The words of the axis choice of the element's properties (card 18.2). */
export const SCROLL_AXIS_LABELS: readonly (readonly [ScrollAxis | "none", string])[] = [
  ["none", "Нет"], ["y", "По вертикали"], ["x", "По горизонтали"],
];

/** The question before «Прокрутка: Нет» when zones lie inside (card 18.2). */
export const UNSCROLL_QUESTION = "Убрать прокрутку? Зоны внутри станут зонами сцены в координатах рамки";

/** Why the other axis is not offered: the panorama is laid along this one (card 18.2). */
export const AXIS_LOCKED_TIP = "Панорама собрана по этой оси: плитки лежат одна за другой";

/**
 * The shift from panorama to scene pixels of a scrolling element at a scroll position.
 *
 * @param e - The element.
 * @param pos - The position, panorama pixels along the axis.
 * @returns The shift.
 */
export function panoramaShift(e: Pick<SceneElement, "x" | "y" | "scroll">, pos: number): [number, number] {
  return e.scroll === "x" ? [e.x - pos, e.y] : [e.x, e.y - pos];
}

/**
 * The zones that lie in a scrolling element.
 *
 * @param scene - The scene.
 * @param element - The element id.
 * @returns The zones, in the order of the list.
 */
export function zonesIn(scene: Scene, element: string): Zone[] {
  return (scene.zones ?? []).filter((z) => z.in === element);
}

/**
 * Can the axis of a scrolling element change? Not when its panorama is laid of several tiles along the axis (card 18.2).
 *
 * @param e - The element.
 * @returns `true` when the other axis may be chosen.
 */
export function axisChangeable(e: SceneElement): boolean {
  return !e.tiles || e.tiles.length <= 1;
}

/**
 * Applies a change to one element of a scene.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The element id.
 * @param fn - Builds the new scene from the element; `null` — the command does not apply.
 * @returns The new scenario or `null`.
 */
function withElementScene(
  s: Scenario, device: string, scene: string, element: string, fn: (e: SceneElement, x: Scene) => Scene | null,
): Scenario | null {
  return withSceneOf(s, device, scene, (x) => {
    const e = x.elements?.find((el) => el.id === element);
    return e ? fn(e, x) : null;
  });
}

/**
 * Replaces one element of a scene.
 *
 * @param x - The scene.
 * @param next - The new element, by its id.
 * @returns The new scene.
 */
function putElement(x: Scene, next: SceneElement): Scene {
  return { ...x, elements: (x.elements ?? []).map((e) => (e.id === next.id ? next : e)) };
}

/**
 * «Прокрутка: Нет / По вертикали / По горизонтали» of an element (cards 18.2, 18.3). A plain element becomes a scrolling
 * one with its image as the only tile and its frame kept. «Нет» makes a scrolling element a plain one with its first
 * tile at the image's own size; the zones inside become zones of the scene where the first position (`start`) shows
 * them — the window asks first ({@link UNSCROLL_QUESTION}). The axis of a panorama of several tiles does not change.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The element id.
 * @param axis - The axis, or `null` for «Нет».
 * @returns The new scenario or `null`.
 */
export function setScrollAxis(s: Scenario, device: string, scene: string, element: string, axis: ScrollAxis | null): Scenario | null {
  return withElementScene(s, device, scene, element, (e, x) => {
    if ((e.scroll ?? null) === axis) return null;
    if (axis === null) {
      const { scroll: _s, tiles, start, w: _w, h: _h, ...rest } = e;
      if (!tiles?.length) return null;
      const next: SceneElement = { ...rest, media: tiles[0] };
      const [dx, dy] = panoramaShift(e, start ?? 0);
      const zones = x.zones?.map((z) => {
        if (z.in !== element) return z;
        const moved = shiftZone(z, dx, dy);
        delete moved.in;
        return moved;
      });
      return { ...putElement(x, next), ...(zones ? { zones } : {}) };
    }
    if (e.scroll !== undefined) {
      if (!axisChangeable(e)) return null;
      const next: SceneElement = { ...e, scroll: axis };
      delete next.start;
      return putElement(x, next);
    }
    const m = e.media !== undefined ? s.media.find((i) => i.id === e.media) : undefined;
    if (!m) return null;
    const { media: _m, ...rest } = e;
    return putElement(x, { ...rest, scroll: axis, tiles: [m.id], w: e.w ?? m.w, h: e.h ?? m.h });
  });
}

/**
 * «Положение при первом показе» of a scrolling element (card 18.2): panorama pixels along the axis, 0 is not stored.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The element id.
 * @param start - The position; a negative or a fractional one is rounded into range.
 * @returns The new scenario or `null`.
 */
export function setScrollStart(s: Scenario, device: string, scene: string, element: string, start: number): Scenario | null {
  if (!Number.isFinite(start)) return null;
  const v = Math.max(0, Math.round(start));
  return withElementScene(s, device, scene, element, (e, x) => {
    if (e.scroll === undefined || (e.start ?? 0) === v) return null;
    const next = { ...e };
    if (v === 0) delete next.start;
    else next.start = v;
    return putElement(x, next);
  });
}

/**
 * «Лежит в элементе» of a zone (card 18.4): a scrolling element takes the zone into its panorama (`in`), where the
 * canvas shows it at the scroll position `pos`; a plain element binds it (`element`, card 4.6); `undefined` — «Сцене».
 * A zone out of a panorama lands where the position shows it. The zone keeps its place on the canvas either way.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param zone - The zone id.
 * @param element - The element id, or `undefined` for the scene.
 * @param pos - The scroll positions the canvas shows, by element id; absent — the element's `start`.
 * @returns The new scenario or `null`.
 */
export function placeZoneIn(
  s: Scenario, device: string, scene: string, zone: string, element: string | undefined, pos: Readonly<Record<string, number>> = {},
): Scenario | null {
  return withSceneOf(s, device, scene, (x) => {
    const i = (x.zones ?? []).findIndex((z) => z.id === zone);
    const z = x.zones?.[i];
    if (!z) return null;
    const host = element !== undefined ? x.elements?.find((e) => e.id === element) : undefined;
    if (element !== undefined && !host) return null;
    if ((z.in ?? z.element) === element && (z.in !== undefined) === (host?.scroll !== undefined)) return null;
    const at = (e: SceneElement) => pos[e.id] ?? e.start ?? 0;
    let next: Zone = { ...z };
    const from = z.in !== undefined ? x.elements?.find((e) => e.id === z.in) : undefined;
    if (from) {
      const [dx, dy] = panoramaShift(from, at(from));
      next = shiftZone(next, dx, dy);
    }
    delete next.in;
    delete next.element;
    if (host?.scroll !== undefined) {
      const [dx, dy] = panoramaShift(host, at(host));
      next = { ...shiftZone(next, -dx, -dy), in: host.id };
    } else if (host) {
      next.element = host.id;
    }
    const zones = x.zones!.slice();
    zones[i] = next;
    return { ...x, zones };
  });
}

/**
 * A new scrolling element on top of a scene (card 18.1): the tiles in order, the frame, the axis.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param tiles - Image ids of the panorama, first to last.
 * @param frame - The frame on the scene.
 * @param axis - The axis.
 * @returns The new scenario and the element, or `null` for an unknown scene or image.
 */
export function addScrollElement(s: Scenario, device: string, scene: string, tiles: readonly string[], frame: Box, axis: ScrollAxis): CreatedObjects | null {
  if (!tiles.length || !tiles.every((t) => s.media.some((m) => m.id === t))) return null;
  const f = { x: Math.round(frame.x), y: Math.round(frame.y), w: Math.round(frame.w), h: Math.round(frame.h) };
  if (f.w <= 0 || f.h <= 0) return null;
  let id = "";
  const scenario = withSceneOf(s, device, scene, (x) => {
    id = `el-${maxSerial(new Set((x.elements ?? []).map((e) => e.id)), "el-") + 1}`;
    return { ...x, elements: [...(x.elements ?? []), { id, scroll: axis, tiles: [...tiles], ...f }] };
  });
  return scenario ? { scenario, created: [{ kind: "element", id }] } : null;
}

/**
 * The stored tiles of a pasted long image as new images of a gallery folder and a scrolling element of them, as one
 * edit (card 18.1: a paste with slicing is undone by one Ctrl+Z, tiles and all).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param shots - The stored tiles, first to last.
 * @param frame - The frame.
 * @param axis - The axis.
 * @param folder - The gallery folder the tiles go to.
 * @returns The new scenario and the element, or `null`.
 */
export function scrollElementWithNew(
  s: Scenario, device: string, scene: string, shots: readonly Screenshot[], frame: Box, axis: ScrollAxis, folder?: string,
): CreatedObjects | null {
  const added = addMedia(s, folder, shots);
  if (added.created.length !== shots.length) return null;
  return addScrollElement(added.scenario, device, scene, added.created, frame, axis);
}

/**
 * «Создать элемент» of the stitching window (card 18.7), as one edit: the stored tiles become images of a gallery folder,
 * and the panorama goes where the window was opened from. From an element — scrolling or plain — the element shows the
 * panorama: `scroll`, `tiles` and the frame of the found area, its image and `start` dropped, the zones inside kept in
 * panorama pixels. From «Вставка» — a new scrolling element on top; on a scene without a screenshot the still part of
 * the screen becomes its screenshot first, at the corner of the scene.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The element the window was opened for, or `null` for «Вставка».
 * @param shots - The stored tiles, first to last.
 * @param frame - The found area: the frame of the element.
 * @param axis - The axis of the series.
 * @param folder - The gallery folder the tiles go to.
 * @param sceneShot - The stored screenshot of the scene, for «Вставка» on a scene without one.
 * @returns The new scenario and the element, or `null` for an unknown scene or element.
 */
export function stitchedWithNew(
  s: Scenario, device: string, scene: string, element: string | null, shots: readonly Screenshot[], frame: Box, axis: ScrollAxis,
  folder?: string, sceneShot?: Screenshot,
): CreatedObjects | null {
  const added = addMedia(s, folder, sceneShot ? [sceneShot, ...shots] : shots);
  if (added.created.length !== shots.length + (sceneShot ? 1 : 0)) return null;
  const tiles = sceneShot ? added.created.slice(1) : added.created;
  if (element === null) {
    let base = added.scenario;
    if (sceneShot) {
      const bg = added.created[0];
      const placed = withSceneOf(base, device, scene, (x) => (x.elements?.length ? null : { ...x, elements: [{ id: "el-1", media: bg, x: 0, y: 0 }] }));
      if (placed) base = placed;
    }
    return addScrollElement(base, device, scene, tiles, frame, axis);
  }
  const f = { x: Math.round(frame.x), y: Math.round(frame.y), w: Math.round(frame.w), h: Math.round(frame.h) };
  const scenario = withElementScene(added.scenario, device, scene, element, (e, x) => {
    const { media: _m, start: _st, ...rest } = e;
    return putElement(x, { ...rest, scroll: axis, tiles: [...tiles], ...f });
  });
  return scenario ? { scenario, created: [{ kind: "element", id: element }] } : null;
}

/** How a long image goes onto a scene (card 18.1): the axis and the frame of the scrolling element. */
export interface LongPlacement {
  axis: ScrollAxis;
  frame: Box;
}

/**
 * Is an image longer than the scene, so that the paste asks how to put it (card 18.1)? It is, when one side goes beyond
 * the scene's; along both — the axis of the larger excess.
 *
 * @param img - The image size.
 * @param scene - The scene size.
 * @returns The axis, or `null` for an image that fits.
 */
export function longAxis(img: { w: number; h: number }, scene: { w: number; h: number }): ScrollAxis | null {
  const ex = img.w - scene.w;
  const ey = img.h - scene.h;
  if (ex <= 0 && ey <= 0) return null;
  return ey >= ex ? "y" : "x";
}

/** The shortest frame of a pasted long image along its axis, as a share of the scene (card 18.1). */
export const MIN_LONG_FRAME_SHARE = 0.25;

/**
 * The frame of a pasted long image (card 18.1). Across the axis it is the image's own size — the checks hold the frame
 * and the panorama equal there — moved back into the scene when it would stick out, and cut by the scene only for an
 * image wider than the scene. Along the axis it runs from the point of the paste to the edge of the scene, but not
 * shorter than a quarter of the scene ({@link MIN_LONG_FRAME_SHARE}): a point near the edge or beyond it moves the
 * start back.
 *
 * @param img - The image size.
 * @param scene - The scene size.
 * @param at - The point of the paste, in scene pixels; outside the scene it is pressed to it.
 * @param axis - The axis.
 * @returns The frame.
 */
export function longFrame(img: { w: number; h: number }, scene: { w: number; h: number }, at: [number, number], axis: ScrollAxis): Box {
  const along = (size: number, point: number) => {
    const min = Math.round(size * MIN_LONG_FRAME_SHARE);
    const start = Math.max(0, Math.min(Math.round(point), size - min));
    return [start, size - start] as const;
  };
  const across = (size: number, own: number, point: number) => {
    const len = Math.min(own, size);
    return [Math.max(0, Math.min(Math.round(point), size - len)), len] as const;
  };
  const [x, w] = axis === "x" ? along(scene.w, at[0]) : across(scene.w, img.w, at[0]);
  const [y, h] = axis === "y" ? along(scene.h, at[1]) : across(scene.h, img.h, at[1]);
  return { x, y, w, h };
}

/**
 * How a long image is cut into tiles not longer than the limit along the axis (card 18.1): equal tiles, the last one
 * the rest.
 *
 * @param length - The image's length along the axis.
 * @param limit - The longest tile.
 * @returns The start and the length of each tile.
 */
export function tileSpans(length: number, limit: number): { from: number; length: number }[] {
  const out: { from: number; length: number }[] = [];
  for (let from = 0; from < length; from += limit) out.push({ from, length: Math.min(limit, length - from) });
  return out;
}

/**
 * The scrolling element a zone lies in, when there is one with a panorama.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param zone - The zone.
 * @returns The element, or `undefined`.
 */
export function hostOf(s: Scenario, device: string, scene: string, zone: Zone): ScrollingElement | undefined {
  if (zone.in === undefined) return undefined;
  const e = sceneOf(s, device, scene)?.elements?.find((x) => x.id === zone.in);
  return e && isScrolling(e) ? e : undefined;
}

/**
 * The range of scroll positions at which a zone is seen whole in its frame (card 18.4: «видна целиком»).
 *
 * @param z - The zone, panorama pixels.
 * @param e - Its scrolling element.
 * @param max - The last position.
 * @returns The first and the last position, or `null` when the zone is longer than the frame or beyond the panorama.
 */
export function wholeRange(z: Zone, e: ScrollingElement, max: number): [number, number] | null {
  const b = boundsOf(z);
  const [a, len] = e.scroll === "y" ? [b.y, b.h] : [b.x, b.w];
  const frame = e.scroll === "y" ? e.h : e.w;
  const from = Math.max(0, a + len - frame);
  const to = Math.min(max, a);
  return from <= to ? [from, to] : null;
}

/**
 * «Заменить панораму» (card 18.2): other tiles behind the same frame. Across the axis the frame takes the size of the
 * new panorama — the checks hold the two equal — and moves back into the scene if it now sticks out; along the axis the
 * frame, the position at the first show and the zones inside stay, and the checks report a zone left beyond the new
 * panorama.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The scrolling element.
 * @param tiles - Image ids of the new panorama, first to last.
 * @returns The new scenario or `null`.
 */
export function setTiles(s: Scenario, device: string, scene: string, element: string, tiles: readonly string[]): Scenario | null {
  const first = s.media.find((m) => m.id === tiles[0]);
  if (!first || !tiles.every((t) => s.media.some((m) => m.id === t))) return null;
  const v = s.variants.find((x) => x.id === device);
  return withElementScene(s, device, scene, element, (e, x) => {
    if (e.scroll === undefined || (e.tiles?.length === tiles.length && e.tiles.every((t, i) => t === tiles[i]))) return null;
    const next: SceneElement = { ...e, tiles: [...tiles] };
    const size = v ? shotSize(v) : null;
    if (e.scroll === "y") {
      next.w = first.w;
      if (size) next.x = Math.max(0, Math.min(e.x, size.w - first.w));
    } else {
      next.h = first.h;
      if (size) next.y = Math.max(0, Math.min(e.y, size.h - first.h));
    }
    return putElement(x, next);
  });
}
