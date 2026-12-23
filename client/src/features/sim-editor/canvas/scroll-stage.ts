/**
 * @module features/sim-editor/canvas/scroll-stage
 * @description Scrolling elements on the canvas of the editor (step 10, cards 18.2, 18.4, 18.5): the scroll position of
 * a frame is a VIEW of the editor — the wheel and the bar change it, the document does not, and it does not go into
 * the undo history. A zone with `in` is stored in panorama pixels; the canvas shows, hits and edits it where the frame
 * puts it at the position of the view.
 *
 * The canvas therefore works on a STAGED document: the zones inside the panoramas of a scene moved to scene pixels by the
 * shift of their frame. Every gesture runs on it as on any document, and its result is unstaged by the SAME shifts — the
 * ones of the document before the gesture. So moving a frame moves the zones inside with it (their scene pixels stay,
 * the shift was taken before the move, their panorama pixels stay), moving a zone moves it in its panorama, and a zone
 * drawn inside a frame is taken into the panorama (`in`). Pure: the canvas holds the positions.
 */
import type { Box, MediaItem, Scenario, Scene, Zone } from "@shared/sim/contract";
import { boundsOf } from "@shared/sim/geometry";
import {
  clampScroll, frameLength, isScrolling, maxScroll, panoramaOf, revealPos, type Panorama, type ScrollingElement,
} from "@shared/sim/scroll";
import { sceneOf, shiftZone, withSceneOf } from "../document/objects";
import { panoramaShift } from "../document/scroll-objects";
import { maxSerial } from "../document/ids";

/** The scroll positions the canvas shows, by `${scene}:${element}`. */
export type ScrollView = Readonly<Record<string, number>>;

/**
 * The key of a frame in a {@link ScrollView}.
 *
 * @param scene - The scene id.
 * @param element - The element id.
 * @returns The key.
 */
export const viewKey = (scene: string, element: string) => `${scene}:${element}`;

/** A scrolling element of the shown scene with its panorama and position. */
export interface Scroller {
  el: ScrollingElement;
  pano: Panorama;
  /** The position shown, panorama pixels along the axis. */
  pos: number;
  /** The last position. */
  max: number;
  /** The shift from panorama to scene pixels at `pos`. */
  dx: number;
  dy: number;
}

/**
 * The scrolling elements of a scene whose panorama is whole, at the positions of the view; a frame the view has not
 * scrolled shows its `start`.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param view - The positions.
 * @returns The scrollers by element id.
 */
export function scrollersOf(s: Scenario, scene: Scene, view: ScrollView): Map<string, Scroller> {
  const out = new Map<string, Scroller>();
  const lib = new Map<string, MediaItem>(s.media.map((m) => [m.id, m]));
  for (const el of scene.elements ?? []) {
    if (!isScrolling(el)) continue;
    const pano = panoramaOf(el, lib);
    if (!pano) continue;
    const max = maxScroll(el, pano);
    const pos = clampScroll(view[viewKey(scene.id, el.id)] ?? el.start ?? 0, max);
    const [dx, dy] = panoramaShift(el, pos);
    out.set(el.id, { el, pano, pos, max, dx, dy });
  }
  return out;
}

/**
 * The scene with the zones inside its panoramas moved to scene pixels.
 *
 * @param scene - The scene.
 * @param sc - Its scrollers.
 * @param dir - `1` stages, `-1` unstages.
 * @returns The scene; the same object when nothing lies in a panorama.
 */
export function stageScene(scene: Scene, sc: ReadonlyMap<string, Scroller>, dir: 1 | -1 = 1): Scene {
  if (!scene.zones?.some((z) => z.in !== undefined && sc.has(z.in))) return scene;
  return {
    ...scene,
    zones: scene.zones.map((z) => {
      const host = z.in !== undefined ? sc.get(z.in) : undefined;
      return host ? shiftZone(z, dir * host.dx, dir * host.dy) : z;
    }),
  };
}

/**
 * The staged document of a scene and the scrollers it was staged by.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param view - The positions.
 * @returns The staged document (the same object when nothing is staged) and the scrollers.
 */
export function stagedDoc(s: Scenario, device: string, scene: string, view: ScrollView): { doc: Scenario; sc: Map<string, Scroller> } {
  const x = sceneOf(s, device, scene);
  const sc = x ? scrollersOf(s, x, view) : new Map<string, Scroller>();
  if (!x || !sc.size) return { doc: s, sc };
  const staged = stageScene(x, sc);
  return { doc: staged === x ? s : withSceneOf(s, device, scene, () => staged) ?? s, sc };
}

/**
 * The topmost visible scrolling element whose frame holds a scene point.
 *
 * @param scene - The scene.
 * @param sc - Its scrollers.
 * @param x - Scene x.
 * @param y - Scene y.
 * @returns The scroller, or `undefined`.
 */
export function scrollerAt(scene: Scene, sc: ReadonlyMap<string, Scroller>, x: number, y: number): Scroller | undefined {
  const els = scene.elements ?? [];
  for (let i = els.length - 1; i >= 0; i -= 1) {
    const host = sc.get(els[i].id);
    if (host && !host.el.hidden && x >= host.el.x && y >= host.el.y && x < host.el.x + host.el.w && y < host.el.y + host.el.h) return host;
  }
  return undefined;
}

/**
 * Does a staged zone show in its frame at all?
 *
 * @param z - The zone, scene pixels.
 * @param host - Its scroller.
 * @returns `true` when the zone and the frame overlap.
 */
export function seenInFrame(z: Zone, host: Scroller): boolean {
  const b = boundsOf(z);
  const f = host.el;
  return b.x < f.x + f.w && b.x + b.w > f.x && b.y < f.y + f.h && b.y + b.h > f.y;
}

/**
 * Runs a gesture of the canvas on the staged document and returns the real one: the result is unstaged by the shifts
 * of the document before the gesture. With `adopt`, a zone the gesture created whose middle lies in a frame is taken
 * into that panorama (card 18.4: «Зона, нарисованная внутри рамки, ложится в прокрутку сразу»).
 *
 * @param s - The real document.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param view - The positions.
 * @param fn - The gesture on the staged document.
 * @param adopt - Whether new zones are taken into a panorama.
 * @returns The real document after the gesture, or `null`.
 */
export function runStaged(
  s: Scenario, device: string, scene: string, view: ScrollView, fn: (staged: Scenario) => Scenario | null, adopt = false,
): Scenario | null {
  const { doc, sc } = stagedDoc(s, device, scene, view);
  const out = fn(doc);
  if (!out || !sc.size) return out;
  const before = new Set((sceneOf(doc, device, scene)?.zones ?? []).map((z) => z.id));
  return withSceneOf(out, device, scene, (x) => {
    let next = x;
    if (adopt) {
      next = {
        ...x,
        zones: x.zones?.map((z) => {
          if (before.has(z.id) || z.in !== undefined || z.element !== undefined) return z;
          const b = boundsOf(z);
          const host = scrollerAt(x, sc, b.x + b.w / 2, b.y + b.h / 2);
          return host ? { ...z, in: host.el.id } : z;
        }),
      };
    }
    return stageScene(next, sc, -1);
  }) ?? out;
}

/**
 * The view with a frame scrolled to a position.
 *
 * @param view - The positions.
 * @param scene - The scene id.
 * @param host - The scroller.
 * @param pos - The position asked for.
 * @returns The new view, or the same one when the position stays.
 */
export function scrollView(view: ScrollView, scene: string, host: Scroller, pos: number): ScrollView {
  const to = clampScroll(pos, host.max);
  return to === host.pos ? view : { ...view, [viewKey(scene, host.el.id)]: to };
}

/**
 * The view with the frame of a zone inside a panorama scrolled to it when it is not seen whole (card 18.4: a click on
 * the zone in the tree scrolls the frame to it), as a browser scrolls a control into view.
 *
 * @param view - The positions.
 * @param scene - The scene id.
 * @param z - The zone, panorama pixels.
 * @param host - Its scroller.
 * @returns The new view, or the same one.
 */
export function revealIn(view: ScrollView, scene: string, z: Zone, host: Scroller): ScrollView {
  return scrollView(view, scene, host, revealPos(z, host.el, host.pos, host.max));
}

/**
 * The words under the canvas for a selected scrolling element: «0 из 3888 px» (card 18.2).
 *
 * @param host - The scroller.
 * @returns The words.
 */
export function positionText(host: Scroller): string {
  return `${host.pos} из ${host.max} px`;
}

/**
 * The thumb of the bar of a frame, as fractions of the track (the player's bar, card 18.2).
 *
 * @param host - The scroller.
 * @returns The start and the length of the thumb, from 0 to 1.
 */
export function thumbOf(host: Scroller): { from: number; size: number } {
  const len = frameLength(host.el);
  const total = len + host.max;
  const size = total > 0 ? Math.min(1, len / total) : 1;
  return { from: host.max > 0 ? (host.pos / host.max) * (1 - size) : 0, size };
}

/**
 * The position a thumb dragged by a part of the track gives.
 *
 * @param host - The scroller at the press.
 * @param startPos - The position at the press.
 * @param delta - The shift of the pointer as a fraction of the track.
 * @returns The position.
 */
export function dragThumb(host: Scroller, startPos: number, delta: number): number {
  const { size } = thumbOf(host);
  const room = 1 - size;
  return clampScroll(room > 0 ? startPos + (delta / room) * host.max : startPos, host.max);
}

/**
 * The frame of a scrolling element as a box, scene pixels.
 *
 * @param host - The scroller.
 * @returns The frame.
 */
export function frameOfHost(host: Scroller): Box {
  return { x: host.el.x, y: host.el.y, w: host.el.w, h: host.el.h };
}

/**
 * The view with a frame scrolled by a shift from where the view has it — one notch of the wheel.
 *
 * @param view - The positions.
 * @param scene - The scene id.
 * @param host - The scroller (its `start` and `max`).
 * @param delta - The shift, panorama pixels.
 * @returns The new view, or the same one at an end of the panorama.
 */
export function scrollBy(view: ScrollView, scene: string, host: Scroller, delta: number): ScrollView {
  const key = viewKey(scene, host.el.id);
  const now = clampScroll(view[key] ?? host.el.start ?? 0, host.max);
  const to = clampScroll(now + delta, host.max);
  return to === now ? view : { ...view, [key]: to };
}

/**
 * The document of «Развернуть панораму» (card 18.5): the scene holds only the panorama of one element, laid whole from
 * the corner, and the zones inside it — their panorama pixels are the pixels of this scene. The other elements, zones,
 * fields, consoles and menus of the scene are not shown there.
 *
 * @param s - The real document.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The scrolling element.
 * @returns The document and the size of the panorama, or `null` without such an element with a whole panorama.
 */
export function panoramaDoc(s: Scenario, device: string, scene: string, element: string): { doc: Scenario; w: number; h: number } | null {
  const x = sceneOf(s, device, scene);
  const host = x ? scrollersOf(s, x, {}).get(element) : undefined;
  if (!x || !host) return null;
  const { w, h } = host.pano;
  const only: Scene = {
    id: x.id,
    ...(x.title !== undefined ? { title: x.title } : {}),
    elements: [{ id: element, scroll: host.el.scroll, tiles: host.el.tiles, x: 0, y: 0, w, h }],
    zones: (x.zones ?? []).filter((z) => z.in === element),
  } as Scene;
  const doc = withSceneOf(s, device, scene, () => only);
  return doc ? { doc, w, h } : null;
}

/**
 * The real document after an edit in «Развернуть панораму»: the zones of the panorama come back into the scene in their
 * places of the list, a zone deleted there is deleted, a new one is appended and lies in the panorama.
 *
 * @param real - The real document before the edit.
 * @param edited - The panorama document after it.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The scrolling element.
 * @returns The real document after the edit, or `null` when nothing changed.
 */
export function fromPanoramaDoc(real: Scenario, edited: Scenario | null, device: string, scene: string, element: string): Scenario | null {
  const out = edited ? sceneOf(edited, device, scene) : undefined;
  if (!edited || !out) return null;
  const inside = new Map((out.zones ?? []).map((z) => [z.id, z.in === undefined ? { ...z, in: element } : z]));
  // The panorama document does not hold the other zones of the scene: a new zone takes an id free in the real one.
  const taken = new Set(real.variants.flatMap((v) => v.scenes.flatMap((x) => (x.zones ?? []).map((z) => z.id))));
  let serial = maxSerial(taken, "zone-");
  const next = withSceneOf(real, device, scene, (x) => {
    const mine = new Set((x.zones ?? []).filter((z) => z.in === element).map((z) => z.id));
    const zones = (x.zones ?? []).flatMap((z) => (z.in !== element ? [z] : inside.has(z.id) ? [inside.get(z.id)!] : []));
    for (const [id, z] of inside) {
      if (mine.has(id)) continue;
      serial += 1;
      zones.push(taken.has(id) ? { ...z, id: `zone-${serial}` } : z);
      taken.add(id);
    }
    return { ...x, zones };
  });
  // Images and the rest of the scenario may change in the edit as well (a new zone id is issued over the whole scenario).
  return next ? { ...next, media: edited.media } : null;
}
