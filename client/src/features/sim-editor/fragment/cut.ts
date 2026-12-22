/**
 * @module features/sim-editor/fragment/cut
 * @description The cut of a fragment (plan Э9, decisions Э9-5 and Э9-6; decision 42): the pixels of the frame are
 * copied out of the source, everything outside the shape — a rectangle, an ellipse or a polygon — becomes transparent,
 * and so does the colour picked as transparent, within a tolerance: either every such pixel inside the shape, or only
 * the background connected to the edge of the shape («Только фон, соединённый с краем»), filled from the edges so a
 * white letter inside a white-framed window stays. Works over plain RGBA arrays, so it is checked without a browser;
 * the dialog reads the source from a `canvas` and writes the result back into one. No dependencies (Р-6).
 */
import { parseColor } from "@shared/sim/recolor";

/** RGBA pixels, four bytes a pixel, row by row. */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** A frame in the pixels of the source. */
export interface CutRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A vertex of a polygon, in the pixels of the source. */
export type CutPoint = readonly [number, number];

/** The shape of the cut: the frame itself, the ellipse inscribed in it, or a polygon whose box the frame is. */
export type CutShape = { kind: "rect" } | { kind: "ellipse" } | { kind: "polygon"; points: readonly CutPoint[] };

/** The transparent colour. */
export interface CutKey {
  /** `#RRGGBB`. */
  color: string;
  /** The largest RGB distance from the colour still made transparent, 0–50. */
  tolerance: number;
  /** Only the background connected to the edge of the shape. */
  edgeOnly: boolean;
}

/** The default tolerance of the transparent colour (card 12.15). */
export const DEFAULT_CUT_TOLERANCE = 12;

/** The largest tolerance the slider gives (card 12.15). */
export const MAX_CUT_TOLERANCE = 50;

/**
 * Whether a point lies inside a polygon, by the even-odd rule.
 *
 * @param points - The vertices.
 * @param x - The x of the point.
 * @param y - The y of the point.
 * @returns `true` inside.
 */
export function insidePolygon(points: readonly CutPoint[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Which pixels of the frame belong to the shape: the middle of a pixel decides.
 *
 * @param shape - The shape.
 * @param frame - The frame, source pixels.
 * @returns One byte a pixel of the frame, row by row: 1 inside, 0 outside.
 */
export function shapeMask(shape: CutShape, frame: CutRect): Uint8Array {
  const w = Math.max(0, Math.round(frame.w));
  const h = Math.max(0, Math.round(frame.h));
  const mask = new Uint8Array(w * h);
  if (shape.kind === "rect") return mask.fill(1);
  if (shape.kind === "polygon" && shape.points.length < 3) return mask;
  const rx = w / 2;
  const ry = h / 2;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const cx = i + 0.5;
      const cy = j + 0.5;
      const on = shape.kind === "ellipse"
        ? ((cx - rx) / rx) ** 2 + ((cy - ry) / ry) ** 2 <= 1
        : insidePolygon(shape.points, frame.x + cx, frame.y + cy);
      if (on) mask[j * w + i] = 1;
    }
  }
  return mask;
}

/**
 * Copies the pixels of a frame out of the source; what lies beyond the source is transparent.
 *
 * @param src - The source.
 * @param frame - The frame, source pixels.
 * @returns The pixels of the frame.
 */
export function cropPixels(src: Pixels, frame: CutRect): Pixels {
  const w = Math.max(0, Math.round(frame.w));
  const h = Math.max(0, Math.round(frame.h));
  const fx = Math.round(frame.x);
  const fy = Math.round(frame.y);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < h; j++) {
    const sy = fy + j;
    if (sy < 0 || sy >= src.height) continue;
    for (let i = 0; i < w; i++) {
      const sx = fx + i;
      if (sx < 0 || sx >= src.width) continue;
      const from = (sy * src.width + sx) * 4;
      data.set(src.data.subarray(from, from + 4), (j * w + i) * 4);
    }
  }
  return { data, width: w, height: h };
}

/**
 * Makes the transparent colour transparent inside the shape: every matching pixel, or only those reached from the
 * edge of the shape through matching pixels (four neighbours).
 *
 * @param px - The pixels of the frame, changed in place.
 * @param mask - The shape over the frame.
 * @param key - The transparent colour.
 * @returns How many pixels became transparent.
 */
export function keyOut(px: Pixels, mask: Uint8Array, key: CutKey): number {
  const rgb = parseColor(key.color);
  if (!rgb) return 0;
  const { data, width: w, height: h } = px;
  const limit2 = Math.max(0, key.tolerance) ** 2;
  const matches = (k: number) => {
    if (!mask[k] || data[k * 4 + 3] === 0) return false;
    const dr = data[k * 4] - rgb[0];
    const dg = data[k * 4 + 1] - rgb[1];
    const db = data[k * 4 + 2] - rgb[2];
    return dr * dr + dg * dg + db * db <= limit2;
  };
  let cleared = 0;
  if (!key.edgeOnly) {
    for (let k = 0; k < w * h; k++) {
      if (matches(k)) { data[k * 4 + 3] = 0; cleared += 1; }
    }
    return cleared;
  }
  // The edge of the shape: a pixel of the shape on the side of the frame or beside a pixel outside the shape.
  const outside = (i: number, j: number) => i < 0 || j < 0 || i >= w || j >= h || !mask[j * w + i];
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      if (!mask[k]) continue;
      if (outside(i - 1, j) || outside(i + 1, j) || outside(i, j - 1) || outside(i, j + 1)) {
        if (matches(k)) { seen[k] = 1; stack.push(k); }
      }
    }
  }
  while (stack.length) {
    const k = stack.pop()!;
    data[k * 4 + 3] = 0;
    cleared += 1;
    const i = k % w;
    const j = (k - i) / w;
    const next = [i > 0 ? k - 1 : -1, i < w - 1 ? k + 1 : -1, j > 0 ? k - w : -1, j < h - 1 ? k + w : -1];
    for (const n of next) {
      if (n >= 0 && !seen[n] && matches(n)) { seen[n] = 1; stack.push(n); }
    }
  }
  return cleared;
}

/**
 * The fragment: the pixels of the frame, transparent outside the shape and where the transparent colour is.
 *
 * @param src - The source.
 * @param frame - The frame, source pixels; of a polygon — the box around its vertices.
 * @param shape - The shape.
 * @param key - The transparent colour, or `null`.
 * @returns The pixels of the fragment, the size of the frame.
 */
export function cutFragment(src: Pixels, frame: CutRect, shape: CutShape, key: CutKey | null): Pixels {
  const px = cropPixels(src, frame);
  const mask = shapeMask(shape, frame);
  for (let k = 0; k < mask.length; k++) if (!mask[k]) px.data[k * 4 + 3] = 0;
  if (key) keyOut(px, mask, key);
  return px;
}
