/**
 * @module features/sim-editor/media/replace
 * @description Replacing the image of an element (cards 12.11, 12.12, 12.17, 12.18; decisions Э3-10, Э3-15) and new
 * images from the clipboard (decision 52, Э3-5). An image of the same size as the element's place replaces it at once;
 * another size is fitted into the place without distorting it — «Вписать с полями» (the whole image, empty margins) or
 * «Растянуть с обрезкой» (the place filled, the overflow cut) — and both are written as `x`, `y`, `w`, `h` of the
 * element, so format v3 gets no new fields. Zones and other elements stay where they are (Э3-15). A file stored for the
 * replacement becomes an image of the gallery in the folder of the image it replaces, and the replacement with it is
 * one edit. Pure functions over the document.
 */
import type { Box, Scenario } from "@shared/sim/contract";
import type { Screenshot } from "../document/commands";
import { addElement, frameOf, isSceneShot, replaceElementMedia, sceneOf, type CreatedObjects } from "../document/objects";
import { addMedia, imagesIn } from "../gallery/media-model";

/** How an image of another size goes into the place. */
export type FitMode = "fit" | "fill";

/** The name a pasted image gets: «Изображение N» (decision 52). */
export const PASTED_TITLE = "Изображение";

/** A size. */
export interface Size {
  w: number;
  h: number;
}

/**
 * Where an image goes inside a place, its proportions kept: «Вписать с полями» shows all of it, «Растянуть с
 * обрезкой» fills the place. The image is centred.
 *
 * @param place - The place.
 * @param img - The size of the image.
 * @param mode - The way.
 * @returns The frame of the image, in the coordinates of the place's scene.
 */
export function fitFrame(place: Box, img: Size, mode: FitMode): Box {
  const sx = place.w / img.w;
  const sy = place.h / img.h;
  const k = mode === "fit" ? Math.min(sx, sy) : Math.max(sx, sy);
  // One whole number per side, so the margins or the cut are the same on both sides of an axis.
  const sx2 = Math.round((img.w * k - place.w) / 2);
  const sy2 = Math.round((img.h * k - place.h) / 2);
  return { x: place.x - sx2, y: place.y - sy2, w: place.w + 2 * sx2, h: place.h + 2 * sy2 };
}

/**
 * The line under the preview of the fit: the margins of «Вписать с полями» or what «Растянуть с обрезкой» cuts.
 *
 * @param place - The place.
 * @param f - The frame of the image.
 * @param mode - The way.
 * @returns «Поля: сверху 60 px, снизу 60 px», «Обрезка: слева 107 px, справа 107 px», or «Без полей и обрезки».
 */
export function fitText(place: Box, f: Box, mode: FitMode): string {
  const sides: [string, number][] = [
    ["сверху", f.y - place.y], ["снизу", place.y + place.h - (f.y + f.h)],
    ["слева", f.x - place.x], ["справа", place.x + place.w - (f.x + f.w)],
  ];
  const parts = sides.map(([n, v]) => [n, mode === "fit" ? v : -v] as const).filter(([, v]) => v > 0).map(([n, v]) => `${n} ${v} px`);
  if (!parts.length) return "Без полей и обрезки";
  return `${mode === "fit" ? "Поля" : "Обрезка"}: ${parts.join(", ")}`;
}

/**
 * The place an element's image fills: its frame.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The element id.
 * @returns The frame, or `undefined` for an unknown element.
 */
export function placeOfElement(s: Scenario, device: string, scene: string, element: string): Box | undefined {
  const sc = sceneOf(s, device, scene);
  return sc ? frameOf(s, sc, { kind: "element", id: element }) : undefined;
}

/**
 * Whether an image fits a place as it is.
 *
 * @param place - The place.
 * @param img - The image.
 * @returns `true` when the sizes match.
 */
export const sameSize = (place: Size, img: Size) => place.w === img.w && place.h === img.h;

/**
 * Replaces the image of an element with an image of the gallery: at once when the size matches the place, else by
 * the frame of the chosen way.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The element id.
 * @param media - The new image.
 * @param mode - The way, when the size does not match.
 * @returns The new scenario, or `null` when nothing changes.
 */
export function replaceWith(s: Scenario, device: string, scene: string, element: string, media: string, mode?: FitMode): Scenario | null {
  const place = placeOfElement(s, device, scene, element);
  const m = s.media.find((x) => x.id === media);
  if (!place || !m) return null;
  // The same size: the element keeps its place, its size is the image's own.
  if (sameSize(place, m)) return replaceElementMedia(s, device, scene, element, media);
  return replaceElementMedia(s, device, scene, element, media, fitFrame(place, m, mode ?? "fit"));
}

/**
 * Stores a new image in the gallery and replaces the image of an element with it, as one edit. The new image goes to
 * the folder of the one it replaces.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The element id.
 * @param shot - The stored file.
 * @param mode - The way, when the size does not match.
 * @returns The new scenario and the new image id, or `null` for an unknown element.
 */
export function replaceWithNew(
  s: Scenario, device: string, scene: string, element: string, shot: Screenshot, mode?: FitMode,
): { scenario: Scenario; media: string } | null {
  const old = sceneOf(s, device, scene)?.elements?.find((e) => e.id === element);
  if (!old) return null;
  const folder = s.media.find((m) => m.id === old.media)?.folder;
  const added = addMedia(s, folder, [shot]);
  const media = added.created[0];
  if (!media) return null;
  const scenario = replaceWith(added.scenario, device, scene, element, media, mode);
  return scenario ? { scenario, media } : null;
}

/**
 * The name of an image pasted into a folder: «Изображение N», N the next free number there (decision 52).
 *
 * @param s - The scenario.
 * @param folder - The folder.
 * @returns The name.
 */
export function pastedTitle(s: Scenario, folder: string | undefined): string {
  const taken = new Set(imagesIn(s, folder).map((m) => m.title));
  for (let n = 1; ; n += 1) {
    const title = `${PASTED_TITLE} ${n}`;
    if (!taken.has(title)) return title;
  }
}

/**
 * Stores a new image in the gallery root and puts it on a scene as a new element, as one edit.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param shot - The stored file.
 * @param at - The top left corner of the element.
 * @returns The new scenario and the new element, or `null` for an unknown scene.
 */
export function elementWithNew(s: Scenario, device: string, scene: string, shot: Screenshot, at: [number, number]): CreatedObjects | null {
  const added = addMedia(s, undefined, [shot]);
  const media = added.created[0];
  return media ? addElement(added.scenario, device, scene, media, at) : null;
}

/**
 * Replaces the file of a gallery image itself (its id stays, so every scene that uses it shows the new file): the
 * gallery's «Заменить файл…».
 *
 * @param s - The scenario.
 * @param media - The image id.
 * @param shot - The stored file.
 * @returns The new scenario, or `null` for an unknown image.
 */
export function replaceMediaFile(s: Scenario, media: string, shot: Screenshot): Scenario | null {
  if (!s.media.some((m) => m.id === media)) return null;
  return { ...s, media: s.media.map((m) => (m.id === media ? { ...m, file: shot.file, w: shot.w, h: shot.h } : m)) };
}

/**
 * The words of the message after a replacement (card 12.17): the screenshot of a scene, or an element of it.
 *
 * @param s - The scenario after the replacement.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The element id.
 * @param media - The new image.
 * @returns The line under «Изображение заменено».
 */
export function replacedText(s: Scenario, device: string, scene: string, element: string, media: string): string {
  const sc = sceneOf(s, device, scene);
  const title = s.media.find((m) => m.id === media)?.title ?? media;
  if (!sc) return `«${title}»`;
  return isSceneShot(sc, element)
    ? `Скриншот сцены «${sc.title ?? sc.id}» — «${title}»`
    : `Элемент «${element}» сцены «${sc.title ?? sc.id}» — «${title}»`;
}

/**
 * The words of the message after «Заменить панораму» (card 18.2): the element, the first tile and how many, and the
 * frame — it takes the size of the new panorama across the axis, so the author sees it changed.
 *
 * @param s - The scenario after the replacement.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param element - The scrolling element.
 * @returns The line under «Панорама заменена».
 */
export function replacedPanoramaText(s: Scenario, device: string, scene: string, element: string): string {
  const sc = sceneOf(s, device, scene);
  const e = sc?.elements?.find((x) => x.id === element);
  if (!sc || !e?.tiles?.length) return `Элемент «${element}»`;
  const title = s.media.find((m) => m.id === e.tiles![0])?.title ?? e.tiles[0];
  return `Элемент «${element}» сцены «${sc.title ?? sc.id}» — «${title}», плиток ${e.tiles.length}; рамка ${e.w} × ${e.h}`;
}
