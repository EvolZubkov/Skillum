/**
 * @module features/sim-editor/canvas/screenshot-look
 * @description «Взять вид со скриншота» (decision 144, cards 5.13, 5.14): the background of a field place is the colour
 * that fills its frame on the screenshot, and the frame of the normal state turns transparent — the field reads as part
 * of the system's screen rather than a foreign white box. The scene is composed the way the pipette composes it
 * (`./pipette`), and the colour is the one that takes at least half of the pixels inside the frame, without the band
 * «Кнопка справа»; a picture or a gradient has no such colour, and then nothing is taken. No dependencies (Р-6).
 */
import type { Box, FieldDef, FieldPlacement, Scenario } from "@shared/sim/contract";
import { placeTrailing } from "@shared/sim/field-look";
import { frameOf, sceneOf } from "../document/objects";
import { placeBox } from "../document/place-geometry";
import type { PlaceLookPatch } from "../document/look";
import { composeScene, hexOf, type PickLayer } from "./pipette";

/** The share of the pixels the background colour has to take inside the frame. */
export const DOMINANT_SHARE = 0.5;

/** Pixels skipped at each edge of the frame: the border the screenshot draws round its own field. */
const INSET = 2;

/**
 * The colour that takes at least `share` of the pixels of a box of a composed scene.
 *
 * @param canvas - The composed scene.
 * @param box - The box, stage pixels.
 * @param share - The least share, 0–1.
 * @returns The hex, or `null` when no colour takes that much.
 */
export function dominantColor(canvas: HTMLCanvasElement, box: Box, share = DOMINANT_SHARE): string | null {
  const x = Math.max(0, Math.floor(box.x));
  const y = Math.max(0, Math.floor(box.y));
  const w = Math.min(canvas.width - x, Math.floor(box.w));
  const h = Math.min(canvas.height - y, Math.floor(box.h));
  if (w <= 0 || h <= 0) return null;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const d = ctx.getImageData(x, y, w, h).data;
  const counts = new Map<number, number>();
  let best = 0;
  let bestKey = -1;
  for (let i = 0; i < d.length; i += 4) {
    const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    if (n > best) { best = n; bestKey = key; }
  }
  if (bestKey < 0 || best < share * w * h) return null;
  return hexOf(bestKey >> 16, (bestKey >> 8) & 0xff, bestKey & 0xff);
}

/**
 * The layers of a scene the colour is read from: its visible elements, bottom first, and the element the place belongs
 * to even while it is hidden — a field of a dialog stands on the dialog.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param place - The place.
 * @returns The layers.
 */
export function sceneLayers(s: Scenario, device: string, scene: string, place: FieldPlacement): PickLayer[] {
  const sc = sceneOf(s, device, scene);
  if (!sc) return [];
  return (sc.elements ?? []).flatMap((el) => {
    if (el.hidden && el.id !== place.element) return [];
    const f = frameOf(s, sc, { kind: "element", id: el.id });
    const m = s.media.find((x) => x.id === el.media);
    return f && m ? [{ src: m.file, box: f }] : [];
  });
}

/**
 * The part of the frame of a place the background is read from: inside the screenshot's border, without the band.
 *
 * @param place - The place.
 * @param list - The place is the closed field of a list.
 * @returns The box, or `null` when nothing is left.
 */
export function sampleBox(place: FieldPlacement, list: boolean): Box | null {
  const box = placeBox(place);
  if (!box) return null;
  const w = box.w - placeTrailing(place, list) - 2 * INSET;
  const h = box.h - 2 * INSET;
  return w > 0 && h > 0 ? { x: box.x + INSET, y: box.y + INSET, w, h } : null;
}

/**
 * Whether a place takes its look from the screenshot: a text field and the closed field of a list draw a background;
 * a check box and options do not.
 *
 * @param def - The field.
 * @param place - The place.
 * @returns `true` — it does.
 */
export function takesScreenshotLook(def: FieldDef | undefined, place: FieldPlacement | undefined): boolean {
  if (!def || !place) return false;
  return def.kind === "text" || (def.kind === "choice" && place.view === "list");
}

/**
 * The frame of a place taken from the screenshot: the background, a transparent border of the normal state, and for
 * a list the frame turned on. The frame in focus stays from the look of the system.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @returns The patch, or `null` when the place has no solid background on the screenshot.
 */
export async function lookFromScreenshot(s: Scenario, device: string, scene: string, field: string): Promise<NonNullable<PlaceLookPatch["frame"]> | null> {
  const sc = sceneOf(s, device, scene);
  const place = sc?.fields?.find((p) => p.field === field);
  const def = s.fields?.find((f) => f.id === field);
  if (!sc || !place || !def || !takesScreenshotLook(def, place)) return null;
  const list = def.kind === "choice" && place.view === "list";
  const box = sampleBox(place, list);
  if (!box) return null;
  const size = s.variants.find((v) => v.id === device)?.screen;
  const canvas = size ? await composeScene(size.w, size.h, sceneLayers(s, device, scene, place)) : null;
  const background = canvas ? dominantColor(canvas, box) : null;
  if (!background) return null;
  return { normal: { background, borderColor: "transparent" }, ...(list ? { cover: true } : {}) };
}
