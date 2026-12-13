/**
 * @module features/sim-editor/document/place-geometry
 * @description The geometry of a field place on a scene (plan Э4, task 3; decision Э4-7; cards 5.4–5.8), without the
 * commands that change the document. A place of a «Текст» field and a «Выбор» shown as «Список» has one frame
 * (`x, y, w, h`); a «Флажок» has a pair of frames — the mark and the place a click checks it (`mark`, `hit`); a
 * «Выбор» shown as «Варианты» has such a pair per option. A list also has the image of the open list with a row per
 * option. Here: the frame that holds a whole place, its parts, a shift of every part at once, a fresh layout of the
 * parts in a drawn frame, and the alignment of a mark to its hit area.
 */
import type { Box, FieldDef, FieldPlacement, OptionPlace, Rect4 } from "@shared/sim/contract";

/** The side of a mark: no larger than this, scene pixels, when a frame is laid out. */
export const MARK_MAX = 32;

/** A part of a place the canvas edits by handles. */
export type PlacePart =
  /** The mark of a check box, or of an option of a choice. */
  | { which: "mark"; option?: string }
  /** The hit area of a check box, or of an option of a choice. */
  | { which: "hit"; option?: string }
  /** A row of the open list. */
  | { which: "row"; option: string };

/** How «Выровнять отметку по зоне нажатия» aligns the mark (cards 5.5, 5.6). */
export type MarkAlign = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";

/**
 * A frame as a box.
 *
 * @param r - The frame `[x, y, w, h]`.
 * @returns The box.
 */
export const boxOf = (r: Rect4): Box => ({ x: r[0], y: r[1], w: r[2], h: r[3] });

/**
 * A box as a frame, rounded.
 *
 * @param b - The box.
 * @returns The frame.
 */
export const rectOf = (b: Box): Rect4 => [Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h)];

/**
 * The own frame of a place: `x, y, w, h` when all four are set.
 *
 * @param p - The place.
 * @returns The frame, or `undefined`.
 */
export function placeBox(p: FieldPlacement): Box | undefined {
  return p.x !== undefined && p.y !== undefined && p.w !== undefined && p.h !== undefined ? { x: p.x, y: p.y, w: p.w, h: p.h } : undefined;
}

/**
 * The smallest box that holds every given box.
 *
 * @param boxes - The boxes.
 * @returns The union, or `undefined` for none.
 */
export function unionBox(boxes: readonly Box[]): Box | undefined {
  if (!boxes.length) return undefined;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.w));
  const bt = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: r - x, h: bt - y };
}

/**
 * The frame that holds a whole place on the canvas: the own frame of a text field or a list; the pair of a check
 * box; the pairs of every option. A choice without options yet keeps the frame it was drawn in.
 *
 * @param p - The place.
 * @returns The frame, or `undefined` when the place has none.
 */
export function placeFrame(p: FieldPlacement): Box | undefined {
  const parts: Box[] = [];
  if (p.options?.length) for (const o of p.options) parts.push(boxOf(o.mark), boxOf(o.hit));
  if (p.mark) parts.push(boxOf(p.mark));
  if (p.hit) parts.push(boxOf(p.hit));
  if (p.view === "list" || !parts.length) return placeBox(p) ?? unionBox(parts);
  return unionBox(parts);
}

/**
 * Whether the frame of a place changes by handles as a whole: a text field and a list have one frame of their own.
 *
 * @param p - The place.
 * @returns `true` when the place has its own frame.
 */
export function placeHasOwnFrame(p: FieldPlacement): boolean {
  return (p.view === "list" || (!p.options?.length && !p.mark && !p.hit)) && placeBox(p) !== undefined;
}

/**
 * The frame of a part of a place.
 *
 * @param p - The place.
 * @param part - The part.
 * @returns The frame, or `undefined` when the place has no such part.
 */
export function partFrame(p: FieldPlacement, part: PlacePart): Rect4 | undefined {
  if (part.which === "row") return rectOfRow(p, part.option);
  if (part.option === undefined) return part.which === "mark" ? p.mark : p.hit;
  const o = p.options?.find((x) => x.value === part.option);
  return o ? o[part.which] : undefined;
}

/**
 * The frame of a row of the open list.
 *
 * @param p - The place.
 * @param value - The option.
 * @returns The frame, or `undefined`.
 */
function rectOfRow(p: FieldPlacement, value: string): Rect4 | undefined {
  const r = p.list?.rows.find((x) => x.value === value);
  return r ? [r.x, r.y, r.w, r.h] : undefined;
}

/**
 * A frame shifted.
 *
 * @param r - The frame.
 * @param dx - Along x.
 * @param dy - Along y.
 * @returns The shifted frame.
 */
const shiftRect = (r: Rect4, dx: number, dy: number): Rect4 => [Math.round(r[0] + dx), Math.round(r[1] + dy), r[2], r[3]];

/**
 * Shifts every part of a place: its frame, the marks and hit areas, the open list and its rows.
 *
 * @param p - The place.
 * @param dx - Along x.
 * @param dy - Along y.
 * @returns The moved place.
 */
export function shiftPlace(p: FieldPlacement, dx: number, dy: number): FieldPlacement {
  const next: FieldPlacement = { ...p };
  if (p.x !== undefined) next.x = Math.round(p.x + dx);
  if (p.y !== undefined) next.y = Math.round(p.y + dy);
  if (p.mark) next.mark = shiftRect(p.mark, dx, dy);
  if (p.hit) next.hit = shiftRect(p.hit, dx, dy);
  if (p.options) next.options = p.options.map((o) => ({ ...o, mark: shiftRect(o.mark, dx, dy), hit: shiftRect(o.hit, dx, dy) }));
  if (p.list) {
    next.list = {
      ...p.list,
      x: Math.round(p.list.x + dx),
      y: Math.round(p.list.y + dy),
      rows: p.list.rows.map((r) => ({ ...r, x: Math.round(r.x + dx), y: Math.round(r.y + dy) })),
    };
  }
  return next;
}

/**
 * A mark and a hit area laid out in a row: the hit area is the row, the mark a square at its left edge, in the middle
 * of its height, no larger than {@link MARK_MAX}.
 *
 * @param row - The row.
 * @returns The pair.
 */
export function pairIn(row: Box): { mark: Rect4; hit: Rect4 } {
  const side = Math.max(1, Math.min(Math.round(row.h), Math.round(row.w), MARK_MAX));
  return {
    mark: [Math.round(row.x), Math.round(row.y + (row.h - side) / 2), side, side],
    hit: rectOf(row),
  };
}

/**
 * The options of a choice laid out in a frame: one row per option, top to bottom.
 *
 * @param values - The options.
 * @param frame - The frame.
 * @returns The places of the options.
 */
export function optionsIn(values: readonly string[], frame: Box): OptionPlace[] {
  const n = values.length;
  if (!n) return [];
  const h = frame.h / n;
  return values.map((value, i) => ({ value, ...pairIn({ x: frame.x, y: frame.y + i * h, w: frame.w, h }) }));
}

/**
 * The parts of a place a field of its kind needs, laid out in a frame (card 5.8: the frame drawn by the tool): a text
 * field takes the frame; a check box a mark at the left of the frame and the frame as the hit area; a choice a row
 * per option. A choice without options keeps the frame until its first option comes.
 *
 * @param def - The field.
 * @param frame - The frame.
 * @returns The parts of the place besides `field`.
 */
export function layoutIn(def: FieldDef, frame: Box): Omit<FieldPlacement, "field"> {
  const box = { x: Math.round(frame.x), y: Math.round(frame.y), w: Math.round(frame.w), h: Math.round(frame.h) };
  if (def.kind === "check") return pairIn(box);
  if (def.kind === "choice" && def.options?.length) return { options: optionsIn(def.options.map((o) => o.value), box) };
  return box;
}

/**
 * A place made fit for its field (decision 95, a change of kind; a new option): parts it lacks are laid out in the
 * frame it has, parts of another kind are left to the stash of the caller.
 *
 * @param def - The field.
 * @param p - The place.
 * @returns The place, or the same object when it already fits.
 */
export function fitPlace(def: FieldDef, p: FieldPlacement): FieldPlacement {
  const frame = placeFrame(p);
  if (!frame) return p;
  if (def.kind === "text") {
    return placeBox(p) ? p : { ...p, ...frame };
  }
  if (def.kind === "check") {
    if (p.mark && p.hit) return p;
    const { x: _x, y: _y, w: _w, h: _h, ...rest } = p;
    return { ...rest, ...pairIn(frame) };
  }
  if (p.view === "list") return placeBox(p) ? p : { ...p, ...frame };
  const values = (def.options ?? []).map((o) => o.value);
  const have = p.options ?? [];
  const missing = values.filter((v) => !have.some((o) => o.value === v));
  if (!missing.length) return p;
  const { x: _x, y: _y, w: _w, h: _h, ...rest } = p;
  if (!have.length) return { ...rest, options: optionsIn(values, frame) };
  // A new option goes under the last one, at the same step.
  const last = have[have.length - 1];
  const step = have.length > 1 ? last.hit[1] - have[have.length - 2].hit[1] : last.hit[3];
  const added = missing.map((value, i): OptionPlace => ({
    value,
    mark: shiftRect(last.mark, 0, step * (i + 1)),
    hit: shiftRect(last.hit, 0, step * (i + 1)),
  }));
  return { ...rest, options: [...have, ...added] };
}

/**
 * The mark aligned to its hit area along one axis (cards 5.5, 5.6).
 *
 * @param mark - The mark.
 * @param hit - The hit area.
 * @param how - How.
 * @returns The new mark.
 */
export function alignedMark(mark: Rect4, hit: Rect4, how: MarkAlign): Rect4 {
  const [, , w, h] = mark;
  let [x, y] = mark;
  if (how === "left") x = hit[0];
  if (how === "hcenter") x = hit[0] + (hit[2] - w) / 2;
  if (how === "right") x = hit[0] + hit[2] - w;
  if (how === "top") y = hit[1];
  if (how === "vcenter") y = hit[1] + (hit[3] - h) / 2;
  if (how === "bottom") y = hit[1] + hit[3] - h;
  return [Math.round(x), Math.round(y), w, h];
}
