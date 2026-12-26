/**
 * @module features/sim-editor/fragment/target
 * @description Where a cut comes from and where it goes (plan Э9, decisions Э9-1, Э9-2, Э9-7, Э9-8 and question 1;
 * cards 12.13 – 12.15). An entry hands the dialog a target: an image of the gallery, or a slot — the image of an
 * element, the picture of a menu level, the image of the open list of a choice, the image of a checked or unchecked
 * mark. The source is what the slot holds; a mark is cut from the screenshot of its scene (decision 42). The new image
 * goes to the gallery in the folder of the source and, at a slot, into the slot: an element and a level move by the
 * offset of the frame and take its size, so the picture stays where it was on the scene; the frames of menu items and
 * list rows are scene pixels and stay. Pure functions over the document.
 */
import type { Box, FieldPlacement, MediaItem, Scenario, Scene } from "@shared/sim/contract";
import type { Screenshot } from "../document/commands";
import { replaceElementMedia, sceneOf, withSceneOf } from "../document/objects";
import { setScrollAxis } from "../document/scroll-objects";
import { isShortScroll } from "@shared/sim/scroll";
import type { Selection } from "../document/selection";
import { addMedia } from "../gallery/media-model";
import type { CutRect } from "./cut";
import { clampFrame, initialFrame } from "./frame";

/** The state of a mark. */
export type MarkState = "checked" | "unchecked";

/** What the dialog was opened for. */
export type FragmentTarget =
  | { kind: "media"; media: string }
  | { kind: "element"; device: string; scene: string; element: string }
  | { kind: "level"; device: string; scene: string; menu: string; level: string }
  | { kind: "list"; device: string; scene: string; field: string }
  | { kind: "mark"; device: string; scene: string; field: string; state: MarkState; option?: string };

/** What the dialog shows for a target. */
export interface FragmentSource {
  /** The image cut from. */
  media: MediaItem;
  /** The frame the dialog opens with, source pixels. */
  frame: CutRect;
  /** The line under the title after the source: «изображение элемента «menu»». */
  slot: string | null;
  /** The name the new image gets by default. */
  name: string;
  /** The folder of the new image. */
  folder: string | undefined;
  /** A mark: the size of its frame, for the line under the size (card 12.15, 12.28). */
  markSize?: { w: number; h: number };
  /** The scale the dialog opens with, percent; `null` — fitted. */
  zoom: number | null;
}

/** The scale a mark opens with (card 12.15). */
export const MARK_ZOOM = 600;

/**
 * The words of a mark state: «отмеченного», «неотмеченного».
 *
 * @param state - The state.
 * @returns The genitive.
 */
const stateWord = (state: MarkState) => (state === "checked" ? "отмеченного" : "неотмеченного");

/**
 * The frame of a mark of a field place: of the option, or of a check box.
 *
 * @param place - The place.
 * @param option - The option of a choice; `undefined` — the first.
 * @returns The frame, scene pixels.
 */
export function markFrame(place: FieldPlacement, option: string | undefined): Box | undefined {
  const opts = place.options ?? [];
  const o = opts.find((x) => x.value === option) ?? opts[0];
  const r = o?.mark ?? place.mark;
  return r ? { x: r[0], y: r[1], w: r[2], h: r[3] } : undefined;
}

/**
 * An element's frame and image.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param element - The element id.
 * @returns The image and the frame, or `undefined`.
 */
function elementImage(s: Scenario, scene: Scene, element: string): { media: MediaItem; frame: Box } | undefined {
  const e = scene.elements?.find((x) => x.id === element);
  // With nothing to scroll (card 18.3) the element's picture is its only tile.
  const id = e?.media ?? (e && isShortScroll(e, new Map(s.media.map((x) => [x.id, x]))) ? e.tiles![0] : undefined);
  const m = id !== undefined ? s.media.find((x) => x.id === id) : undefined;
  if (!e || !m) return undefined;
  return { media: m, frame: { x: e.x, y: e.y, w: e.w ?? m.w, h: e.h ?? m.h } };
}

/**
 * The source of a cut, the frame it opens with and the words of the dialog.
 *
 * @param s - The scenario.
 * @param t - The target.
 * @returns What the dialog shows, or `null` when the target has no image.
 */
export function fragmentSource(s: Scenario, t: FragmentTarget): FragmentSource | null {
  const fit = (m: MediaItem, slot: string | null, name: string): FragmentSource =>
    ({ media: m, frame: initialFrame(m), slot, name, folder: m.folder, zoom: null });
  if (t.kind === "media") {
    const m = s.media.find((x) => x.id === t.media);
    return m ? fit(m, null, `${m.title} — фрагмент`) : null;
  }
  const sc = sceneOf(s, t.device, t.scene);
  if (!sc) return null;
  if (t.kind === "element") {
    const img = elementImage(s, sc, t.element);
    return img ? fit(img.media, `изображение элемента «${t.element}»`, `${t.element} — фрагмент`) : null;
  }
  if (t.kind === "level") {
    const l = sc.menus?.find((p) => p.menu === t.menu)?.levels?.find((x) => x.item === t.level);
    const m = l ? s.media.find((x) => x.id === l.media) : undefined;
    const title = s.menus?.find((x) => x.id === t.menu)?.title ?? t.menu;
    // The new image is named after the submenu the level shows, as the tree and the inspector name it.
    const sub = s.menus?.flatMap((x) => x.items).find((it) => it.id === t.level)?.submenu;
    const level = s.menus?.find((x) => x.id === sub)?.title ?? t.level;
    return m ? fit(m, `картинка уровня меню «${title}»`, `${level} — уровень`) : null;
  }
  const place = sc.fields?.find((p) => p.field === t.field);
  const f = s.fields?.find((x) => x.id === t.field);
  if (!place || !f) return null;
  const fieldTitle = f.title ?? f.id;
  if (t.kind === "list") {
    const m = place.list ? s.media.find((x) => x.id === place.list!.media) : undefined;
    return m ? fit(m, `изображение списка поля «${fieldTitle}»`, `${fieldTitle} — список`) : null;
  }
  // A mark is cut from the screenshot of its scene, at its frame (decision 42, question 2).
  const shot = sc.elements?.[0] ? elementImage(s, sc, sc.elements[0].id) : undefined;
  const mark = markFrame(place, t.option);
  if (!shot) return null;
  const kx = shot.media.w / (shot.frame.w || shot.media.w);
  const ky = shot.media.h / (shot.frame.h || shot.media.h);
  const frame = mark
    ? clampFrame({ x: (mark.x - shot.frame.x) * kx, y: (mark.y - shot.frame.y) * ky, w: mark.w * kx, h: mark.h * ky }, shot.media)
    : initialFrame(shot.media);
  return {
    media: shot.media,
    frame,
    slot: `изображение ${stateWord(t.state)} для поля «${fieldTitle}»`,
    name: `${fieldTitle} — ${t.state === "checked" ? "отмечено" : "не отмечено"}`,
    folder: shot.media.folder,
    ...(mark ? { markSize: { w: mark.w, h: mark.h } } : {}),
    zoom: MARK_ZOOM,
  };
}

/**
 * The line under the size of a mark (cards 12.15, 12.28): the size matches the mark frame, or the player scales it.
 *
 * @param cut - The size of the cut.
 * @param mark - The size of the mark frame.
 * @param option - The option, for «Как рамка отметки варианта «Почта»».
 * @returns The line and whether it warns.
 */
export function markSizeLine(cut: { w: number; h: number }, mark: { w: number; h: number }, option?: string): { text: string; warn: boolean } {
  const size = `${mark.w} × ${mark.h}`;
  if (cut.w === mark.w && cut.h === mark.h) return { text: `Как рамка отметки${option ? ` варианта «${option}»` : ""}: ${size}`, warn: false };
  const smaller = cut.w <= mark.w && cut.h <= mark.h;
  return { text: `Рамка отметки ${size}: изображение будет ${smaller ? "растянуто" : "сжато"}`, warn: true };
}

/** The result of placing a cut. */
export interface Placed {
  scenario: Scenario;
  media: string;
  /** What the window selects after it. */
  select: Selection | null;
}

/**
 * Stores the cut in the gallery and, at a slot, puts it into the slot — one edit (decision Э9-7).
 *
 * @param s - The scenario.
 * @param t - The target.
 * @param shot - The stored file of the cut.
 * @param frame - The frame cut, source pixels.
 * @returns The new scenario, the new image and the selection, or `null` when the target is gone.
 */
export function placeFragment(s: Scenario, t: FragmentTarget, shot: Screenshot, frame: CutRect): Placed | null {
  const src = fragmentSource(s, t);
  if (!src) return null;
  const added = addMedia(s, src.folder, [shot]);
  const media = added.created[0];
  if (!media) return null;
  const doc = added.scenario;
  if (t.kind === "media") return { scenario: doc, media, select: { kind: "media", media } };
  if (t.kind === "element") {
    const sc = sceneOf(doc, t.device, t.scene);
    const img = sc ? elementImage(doc, sc, t.element) : undefined;
    if (!img) return null;
    // The element's scale is kept: a source shown smaller than its pixels shows the cut as small.
    const kx = img.frame.w / img.media.w;
    const ky = img.frame.h / img.media.h;
    const box = { x: img.frame.x + frame.x * kx, y: img.frame.y + frame.y * ky, w: frame.w * kx, h: frame.h * ky };
    const placed = replaceElementMedia(doc, t.device, t.scene, t.element, media, box);
    // The scroll the author switched on stays: the cut becomes the only tile (card 18.3).
    const axis = sc?.elements?.find((x) => x.id === t.element)?.scroll;
    const next = placed && axis !== undefined ? setScrollAxis(placed, t.device, t.scene, t.element, axis) ?? placed : placed;
    return next ? { scenario: next, media, select: { kind: "element", device: t.device, scene: t.scene, element: t.element } } : null;
  }
  if (t.kind === "level") {
    // The frames of the items are scene pixels: they stay with the menu, which stays where it was.
    const next = withSceneOf(doc, t.device, t.scene, (sc) => {
      const menus = (sc.menus ?? []).map((p) => (p.menu !== t.menu ? p : {
        ...p,
        levels: (p.levels ?? []).map((l) => (l.item !== t.level ? l : { ...l, media, x: Math.round(l.x + frame.x), y: Math.round(l.y + frame.y) })),
      }));
      return { ...sc, menus };
    });
    return next ? { scenario: next, media, select: null } : null;
  }
  if (t.kind === "list") {
    const next = withSceneOf(doc, t.device, t.scene, (sc) => {
      const fields = (sc.fields ?? []).map((p) => {
        if (p.field !== t.field || !p.list) return p;
        const old = s.media.find((x) => x.id === p.list!.media);
        const kx = old ? (p.list.w ?? old.w) / old.w : 1;
        const ky = old ? (p.list.h ?? old.h) / old.h : 1;
        return {
          ...p,
          list: { ...p.list, media, x: Math.round(p.list.x + frame.x * kx), y: Math.round(p.list.y + frame.y * ky), w: Math.round(frame.w * kx), h: Math.round(frame.h * ky) },
        };
      });
      return { ...sc, fields };
    });
    return next ? { scenario: next, media, select: null } : null;
  }
  const next = setMarkImage(doc, t.device, t.scene, t.field, t.state, media);
  return next ? { scenario: next, media, select: null } : null;
}

/**
 * Sets or clears the image of a mark state of a field place (`marks.checked`, `marks.unchecked`).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @param state - The state.
 * @param media - The image, or `undefined` to clear it.
 * @returns The new scenario, or `null` when nothing changes.
 */
export function setMarkImage(s: Scenario, device: string, scene: string, field: string, state: MarkState, media: string | undefined): Scenario | null {
  if (media !== undefined && !s.media.some((m) => m.id === media)) return null;
  return withSceneOf(s, device, scene, (sc) => {
    const i = sc.fields?.findIndex((p) => p.field === field) ?? -1;
    if (i < 0) return null;
    const p = sc.fields![i];
    if (p.marks?.[state] === media) return null;
    const marks = { ...p.marks };
    if (media === undefined) delete marks[state];
    else marks[state] = media;
    const next: FieldPlacement = { ...p, marks };
    if (!marks.checked && !marks.unchecked) delete next.marks;
    const fields = sc.fields!.slice();
    fields[i] = next;
    return { ...sc, fields };
  });
}
