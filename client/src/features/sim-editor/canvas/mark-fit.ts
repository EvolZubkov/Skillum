/**
 * @module features/sim-editor/canvas/mark-fit
 * @description «Подогнать отметки по скриншоту» (decision 145, card 5.16): the mark of an option or a check box is put
 * on the circle or the box the screenshot draws for it. Around the mark the editor guessed (a square of the row's
 * height at the edge of the hit area) the scene is read, the background is the colour that fills most of that piece,
 * and the pixels that differ from it noticeably form outlines; the outline that holds the middle of the guess — or the
 * one nearest to it — is the circle, and the mark takes its outer bounds. An outline too small, too long or running
 * off the piece is no circle or box, and the mark stays. The scene is composed the way the pipette composes it
 * (`./pipette`). No dependencies (Р-6).
 */
import type { Box, FieldPlacement, Rect4, Scenario } from "@shared/sim/contract";
import { sceneOf } from "../document/objects";
import { composeScene } from "./pipette";
import { sceneLayers } from "./screenshot-look";

/** A piece of a composed scene: its pixels and where it stands, stage pixels. */
export interface ScenePixels {
  /** RGBA, row by row. */
  data: Uint8ClampedArray;
  width: number;
  height: number;
  /** Where the piece's top left pixel stands on the stage. */
  x: number;
  y: number;
}

/** How far a channel goes from the background before a pixel counts as a stroke, 0–255. */
export const STROKE_DIFF = 40;

/** The smallest side of an outline, stage pixels: less is a speck of antialiasing or a dot, not a control. */
const MIN_SIDE = 6;

/** The most the longer side of an outline may exceed the shorter: a circle or a box is about square. */
const MAX_ASPECT = 1.35;

/**
 * Where the outline of a mark is searched: the guessed mark and its hit area's edge square, grown by half the side on
 * every edge, so a circle a few pixels off the guess still lies wholly inside.
 *
 * @param mark - The guessed mark `[x, y, w, h]`.
 * @returns The box, stage pixels, whole.
 */
export function searchBox(mark: Rect4): Box {
  const side = Math.max(mark[2], mark[3]);
  const m = Math.max(4, Math.round(side / 2));
  return { x: Math.floor(mark[0] - m), y: Math.floor(mark[1] - m), w: Math.ceil(mark[2] + 2 * m), h: Math.ceil(mark[3] + 2 * m) };
}

/**
 * The background of a piece: the colour most of its pixels have.
 *
 * @param px - The piece.
 * @returns The colour as `[r, g, b]`.
 */
function backgroundOf(px: ScenePixels): [number, number, number] {
  const counts = new Map<number, number>();
  let best = -1;
  let key = 0;
  for (let i = 0; i < px.data.length; i += 4) {
    const k = (px.data[i] << 16) | (px.data[i + 1] << 8) | px.data[i + 2];
    const n = (counts.get(k) ?? 0) + 1;
    counts.set(k, n);
    if (n > best) { best = n; key = k; }
  }
  return [key >> 16, (key >> 8) & 0xff, key & 0xff];
}

/**
 * The outline of a mark in a piece of the scene.
 *
 * @param px - The piece, read round the guessed mark (see {@link searchBox}).
 * @param seed - The middle of the guessed mark, stage pixels.
 * @returns The outer bounds of the outline as `[x, y, w, h]`, stage pixels, or `null` when there is no circle or box.
 */
export function outlineAt(px: ScenePixels, seed: [number, number]): Rect4 | null {
  const { width: w, height: h, data } = px;
  if (w <= 0 || h <= 0) return null;
  const [br, bg, bb] = backgroundOf(px);
  const stroke = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    const o = i * 4;
    if (Math.max(Math.abs(data[o] - br), Math.abs(data[o + 1] - bg), Math.abs(data[o + 2] - bb)) > STROKE_DIFF) stroke[i] = 1;
  }
  // Outlines: the strokes connected through their eight neighbours.
  const seen = new Uint8Array(w * h);
  const sx = seed[0] - px.x;
  const sy = seed[1] - px.y;
  let pick: { x0: number; y0: number; x1: number; y1: number; d: number } | null = null;
  const stack: number[] = [];
  for (let start = 0; start < w * h; start += 1) {
    if (!stroke[start] || seen[start]) continue;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (stroke[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
        }
      }
    }
    // An outline running off the piece belongs to something larger: a border of a panel, a line under the row.
    if (x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1) continue;
    const side = Math.min(x1 - x0 + 1, y1 - y0 + 1);
    const long = Math.max(x1 - x0 + 1, y1 - y0 + 1);
    if (side < MIN_SIDE || long > side * MAX_ASPECT) continue;
    // The one that holds the seed wins; otherwise the nearest, by the distance from the seed to its box.
    const d = Math.hypot(Math.max(x0 - sx, 0, sx - x1), Math.max(y0 - sy, 0, sy - y1));
    if (d > side) continue;
    if (!pick || d < pick.d || (d === pick.d && (x1 - x0) * (y1 - y0) > (pick.x1 - pick.x0) * (pick.y1 - pick.y0))) {
      pick = { x0, y0, x1, y1, d };
    }
  }
  if (!pick) return null;
  return [px.x + pick.x0, px.y + pick.y0, pick.x1 - pick.x0 + 1, pick.y1 - pick.y0 + 1];
}

/**
 * Reads a piece of a composed scene.
 *
 * @param canvas - The composed scene.
 * @param box - The piece, stage pixels.
 * @returns The pixels, or `null` when the piece is off the scene.
 */
export function readPixels(canvas: HTMLCanvasElement, box: Box): ScenePixels | null {
  const x = Math.max(0, box.x);
  const y = Math.max(0, box.y);
  const w = Math.min(canvas.width, box.x + box.w) - x;
  const h = Math.min(canvas.height, box.y + box.h) - y;
  if (w <= 0 || h <= 0) return null;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const img = ctx.getImageData(x, y, w, h);
  return { data: img.data, width: img.width, height: img.height, x, y };
}

/** A mark of a place to fit: the option it belongs to (none for a check box), its title and its frame now. */
export interface MarkSlot {
  option?: string;
  title: string;
  mark: Rect4;
}

/**
 * The marks of a place that can be fitted: one per option of a choice shown as options, one of a check box.
 *
 * @param s - The scenario.
 * @param place - The place.
 * @returns The marks, or an empty list for a text field and a list.
 */
export function markSlots(s: Scenario, place: FieldPlacement): MarkSlot[] {
  const def = s.fields?.find((f) => f.id === place.field);
  if (!def) return [];
  if (def.kind === "check") return place.mark ? [{ title: def.title ?? def.id, mark: place.mark }] : [];
  if (def.kind !== "choice" || place.view === "list") return [];
  return (place.options ?? []).map((o) => ({ option: o.value, title: def.options?.find((x) => x.value === o.value)?.label ?? o.value, mark: o.mark }));
}

/** What fitting the marks of a place found. */
export interface MarkFit {
  /** The marks that moved, with their new frames. */
  moved: { option?: string; mark: Rect4 }[];
  /** How many marks the place has. */
  total: number;
  /** How many outlines were found, the marks already on them included. */
  found: number;
  /** The titles of the options whose outline was not found. */
  missed: string[];
}

/**
 * Fits the marks of a place to the screenshot.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @returns What was found, or `null` when the place has no marks or the scene cannot be composed.
 */
export async function fitMarks(s: Scenario, device: string, scene: string, field: string): Promise<MarkFit | null> {
  const sc = sceneOf(s, device, scene);
  const place = sc?.fields?.find((p) => p.field === field);
  if (!sc || !place) return null;
  const slots = markSlots(s, place);
  if (!slots.length) return null;
  const size = s.variants.find((v) => v.id === device)?.screen;
  const canvas = size ? await composeScene(size.w, size.h, sceneLayers(s, device, scene, place)) : null;
  if (!canvas) return null;
  const fit: MarkFit = { moved: [], total: slots.length, found: 0, missed: [] };
  for (const slot of slots) {
    const px = readPixels(canvas, searchBox(slot.mark));
    const box = px ? outlineAt(px, [slot.mark[0] + slot.mark[2] / 2, slot.mark[1] + slot.mark[3] / 2]) : null;
    if (!box) { fit.missed.push(slot.title); continue; }
    fit.found += 1;
    if (box.some((v, i) => v !== slot.mark[i])) fit.moved.push({ ...(slot.option !== undefined ? { option: slot.option } : {}), mark: box });
  }
  return fit;
}

/**
 * The words of the result (card 5.16).
 *
 * @param fit - The result.
 * @param check - The place is a check box: one mark.
 * @returns The caption under the canvas, and whether anything was found.
 */
export function fitMessage(fit: MarkFit, check: boolean): { text: string; found: boolean } {
  if (!fit.found) {
    return { text: check ? "Отметка не подогнана: на скриншоте не найден квадратик" : "Отметки не подогнаны: на скриншоте у вариантов не найден кружок или квадратик", found: false };
  }
  const undo = "Ctrl+Z — вернуть прежние рамки";
  if (check) return { text: `Отметка подогнана по скриншоту · ${undo}`, found: true };
  const missed = fit.missed.length ? ` · у ${fit.missed.map((t) => `«${t}»`).join(", ")} контур не найден` : "";
  return { text: `Отметки подогнаны по скриншоту: ${fit.found} из ${fit.total}${missed} · ${undo}`, found: true };
}
