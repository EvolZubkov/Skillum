/**
 * @module features/sim-editor/recording/compare
 * @description Comparing the frames of a recording, plan of the recording import, stage И1, task Р5 (decision 4, cards
 * 19.21 and 19.35). Pure functions over RGBA pixels: the browser passes pixels read from a canvas, the tests decode
 * PNG themselves. No dependencies.
 *
 * - **Fingerprint.** A frame is reduced to the average colour of each 8 × 8 cell: a 1920 × 1200 frame becomes 240 × 150
 *   cells, small enough to compare every frame with every scene, fine enough to tell a clock in a corner from a dialog.
 *   The frames are PNG, lossless, so a cell whose average moved at all has changed; the threshold only absorbs the
 *   rounding of the average.
 * - **Regions of difference.** The changed cells are joined into regions — cells closer than one empty cell belong to
 *   one region — and each region is its bounding rectangle in pixels of the frame. Rectangles that overlap are merged.
 *   More than {@link MAX_REGIONS} regions is «Кадры различаются во многих местах»: no frames are drawn (card 19.21).
 * - **Candidate.** A frame is a candidate of an earlier scene when the size is the same and the difference covers no
 *   more than a quarter of the frame (decision 4). The share is the area of the union of the region rectangles: a
 *   dialog counts as its whole box, not as the cells that happen to differ in it.
 * - **Groups of one difference.** Frames that differ from the first frame of a scene in the same places are named
 *   together: «Кадры 4, 6, 7 … только одним: часы в углу» (card 19.35).
 * - **Default image** of a scene: its first frame, unless a foreign window covers it (`obscured`) or it shows a
 *   tooltip; then the first frame without either (card 19.21).
 */
import type { Pixels } from "../fragment/cut";
import type { RecFrame } from "./schema";

export type { Pixels };

/** A rectangle in pixels of the frame. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The side of a fingerprint cell, px. */
export const CELL = 8;

/** The most regions a difference names; beyond it the frames «различаются во многих местах». */
export const MAX_REGIONS = 5;

/** The largest share of the frame a candidate may differ by (decision 4). */
export const CANDIDATE_SHARE = 0.25;

/** A change of a cell's channel average below this is the rounding of the average, not a change. */
const CELL_THRESHOLD = 0.5;

/** A frame reduced to the average colour of its cells. */
export interface Fingerprint {
  /** The size of the frame. */
  width: number;
  height: number;
  /** Cells across and down. */
  cols: number;
  rows: number;
  /** R, G, B averages of each cell, row by row. */
  cells: Float32Array;
}

/** How two frames differ. */
export interface Difference {
  /** False when the sizes differ: nothing else is compared. */
  sameSize: boolean;
  /** The regions, merged, in reading order; empty when the frames are equal or {@link many}. */
  regions: Rect[];
  /** More than {@link MAX_REGIONS} regions. */
  many: boolean;
  /** The share of the frame covered by the union of all regions, 0…1; 1 when the sizes differ. */
  share: number;
  /**
   * The box around every region, also when there are {@link many}: the frame of a fragment «по отличию» (card 19.29).
   * Null when nothing changed, the sizes differ or the comparison gave up past its share.
   */
  bounds: Rect | null;
}

/**
 * Reduce a frame to its fingerprint. A cell at the right or bottom edge averages the pixels it has.
 *
 * @param px - The frame.
 * @returns The fingerprint.
 */
export function fingerprint(px: Pixels): Fingerprint {
  const cols = Math.ceil(px.width / CELL);
  const rows = Math.ceil(px.height / CELL);
  const sums = new Float64Array(cols * rows * 3);
  const counts = new Uint32Array(cols * rows);
  for (let y = 0; y < px.height; y++) {
    const row = Math.floor(y / CELL) * cols;
    for (let x = 0; x < px.width; x++) {
      const c = row + Math.floor(x / CELL);
      const i = (y * px.width + x) * 4;
      sums[c * 3] += px.data[i];
      sums[c * 3 + 1] += px.data[i + 1];
      sums[c * 3 + 2] += px.data[i + 2];
      counts[c]++;
    }
  }
  const cells = new Float32Array(cols * rows * 3);
  for (let c = 0; c < counts.length; c++) {
    for (let k = 0; k < 3; k++) cells[c * 3 + k] = sums[c * 3 + k] / counts[c];
  }
  return { width: px.width, height: px.height, cols, rows, cells };
}

/**
 * The changed cells of two fingerprints of one size.
 *
 * @param a - The first.
 * @param b - The second.
 * @param limit - Stop and return null once more cells than this have changed.
 * @returns One byte a cell, 1 where it changed; null past the limit.
 */
function changedCells(a: Fingerprint, b: Fingerprint, limit = Infinity): Uint8Array | null {
  const out = new Uint8Array(a.cols * a.rows);
  let count = 0;
  for (let c = 0; c < out.length; c++) {
    const i = c * 3;
    if (
      Math.abs(a.cells[i] - b.cells[i]) > CELL_THRESHOLD ||
      Math.abs(a.cells[i + 1] - b.cells[i + 1]) > CELL_THRESHOLD ||
      Math.abs(a.cells[i + 2] - b.cells[i + 2]) > CELL_THRESHOLD
    ) {
      out[c] = 1;
      if (++count > limit) return null;
    }
  }
  return out;
}

/**
 * The cells of two fingerprints of one size that changed.
 *
 * @param a - The first.
 * @param b - The second.
 * @returns One byte a cell, 1 where it changed.
 */
export function changedMask(a: Fingerprint, b: Fingerprint): Uint8Array {
  return changedCells(a, b)!;
}

/**
 * Compare two frames.
 *
 * @param a - The fingerprint of one frame, usually the image of the scene.
 * @param b - The fingerprint of the other.
 * @param maxShare - Give up once the changed cells alone cover more than this share of the frame: the regions cover
 *   at least the cells, so such frames cannot fit a smaller share. Saves time when a frame is compared with every
 *   scene; the result is then `share: 1` without regions.
 * @returns Where and how much they differ.
 */
export function difference(a: Fingerprint, b: Fingerprint, maxShare = 1): Difference {
  if (a.width !== b.width || a.height !== b.height) {
    return { sameSize: false, regions: [], many: false, share: 1, bounds: null };
  }
  const changed = changedCells(a, b, maxShare < 1 ? Math.floor(maxShare * a.cols * a.rows) : Infinity);
  if (!changed) return { sameSize: true, regions: [], many: true, share: 1, bounds: null };
  const boxes = cellRegions(changed, a);
  const share = unionArea(boxes) / (a.width * a.height);
  const many = boxes.length > MAX_REGIONS;
  return { sameSize: true, regions: many ? [] : boxes, many, share, bounds: boundsOf(boxes) };
}

/**
 * The regions of marked cells as rectangles in pixels of the frame: cells closer than one empty cell are one region,
 * overlapping boxes are merged.
 *
 * @param marked - One byte a cell of the fingerprint, non-zero where marked.
 * @param f - The fingerprint the cells belong to.
 * @returns The merged boxes, top to bottom, left to right.
 */
export function cellRegions(marked: Uint8Array, f: Fingerprint): Rect[] {
  return mergeOverlapping(components(marked, f.cols, f.rows).map((r) => toPixels(r, f)));
}

/** The box around rectangles, or null for none. */
function boundsOf(rects: readonly Rect[]): Rect | null {
  if (!rects.length) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    w: Math.max(...rects.map((r) => r.x + r.w)) - x,
    h: Math.max(...rects.map((r) => r.y + r.h)) - y,
  };
}

/**
 * Whether a frame may be a candidate of a scene whose image differs from it so (decision 4).
 *
 * @param d - The difference of the frame from the scene's image.
 * @returns True for the same size and a difference of no more than a quarter of the frame.
 */
export function isCandidate(d: Difference): boolean {
  return d.sameSize && d.share <= CANDIDATE_SHARE;
}

/** A scene to compare a frame with: its key and the fingerprints of the frames it already has, the first first. */
export interface SceneSample<K> {
  key: K;
  prints: readonly Fingerprint[];
}

/**
 * The earlier scene a frame is a candidate of: the scene whose frame it differs from least, among the scenes it may be
 * a candidate of. A frame is compared with every frame of a scene, so a scene whose clock moved twice still takes a
 * third frame with the clock moved again.
 *
 * @param print - The fingerprint of the frame.
 * @param scenes - The scenes started before it.
 * @returns The scene and the difference from its closest frame, or null — the frame starts a new scene.
 */
export function closestScene<K>(
  print: Fingerprint,
  scenes: readonly SceneSample<K>[],
): { key: K; frame: number; difference: Difference } | null {
  let best: { key: K; frame: number; difference: Difference } | null = null;
  for (const s of scenes) {
    s.prints.forEach((p, i) => {
      const d = difference(p, print, CANDIDATE_SHARE);
      if (isCandidate(d) && (!best || d.share < best.difference.share)) best = { key: s.key, frame: i, difference: d };
    });
  }
  return best;
}

/**
 * Join changed cells into regions: cells closer than one empty cell are one region.
 *
 * @param changed - One byte a cell.
 * @param cols - Cells across.
 * @param rows - Cells down.
 * @returns The bounding boxes of the regions, in cells.
 */
function components(changed: Uint8Array, cols: number, rows: number): Rect[] {
  const label = new Int32Array(changed.length).fill(-1);
  const out: Rect[] = [];
  const stack: number[] = [];
  for (let start = 0; start < changed.length; start++) {
    if (!changed[start] || label[start] >= 0) continue;
    const id = out.length;
    let x0 = cols, y0 = rows, x1 = -1, y1 = -1;
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const c = stack.pop()!;
      const cx = c % cols;
      const cy = (c - cx) / cols;
      x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
      // Neighbours up to two cells away: a gap of one empty cell does not split a region.
      for (let dy = -2; dy <= 2; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= rows) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = cx + dx;
          if (nx < 0 || nx >= cols) continue;
          const n = ny * cols + nx;
          if (changed[n] && label[n] < 0) {
            label[n] = id;
            stack.push(n);
          }
        }
      }
    }
    out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  return out;
}

/** A box in cells as pixels of the frame, cut at its edge. */
function toPixels(r: Rect, f: Fingerprint): Rect {
  const x = r.x * CELL;
  const y = r.y * CELL;
  return { x, y, w: Math.min(f.width, (r.x + r.w) * CELL) - x, h: Math.min(f.height, (r.y + r.h) * CELL) - y };
}

/** Whether two rectangles share any pixel. */
function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Merge rectangles that overlap until none do, and sort them top to bottom, left to right.
 *
 * @param rects - The rectangles.
 * @returns The merged ones.
 */
export function mergeOverlapping(rects: readonly Rect[]): Rect[] {
  const out = rects.map((r) => ({ ...r }));
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < out.length && !merged; i++) {
      for (let j = i + 1; j < out.length; j++) {
        if (!overlaps(out[i], out[j])) continue;
        const a = out[i];
        const b = out[j];
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        out[i] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
        out.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

/** The area of rectangles that do not overlap (as {@link mergeOverlapping} leaves them). */
function unionArea(rects: readonly Rect[]): number {
  return rects.reduce((s, r) => s + r.w * r.h, 0);
}

/** The share of the smaller of two rectangles that the other covers. */
function coverShare(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.min(a.w * a.h, b.w * b.h);
}

/**
 * Whether two differences are «one and the same»: the same number of regions, each region of one covered by a region
 * of the other at least by half. A clock that shows another minute changes a slightly different set of cells each
 * time; the region stays in the corner.
 *
 * @param a - One difference.
 * @param b - The other.
 * @returns True when they name the same places.
 */
export function sameDifference(a: Difference, b: Difference): boolean {
  if (!a.sameSize || !b.sameSize || a.many || b.many) return false;
  if (!a.regions.length || a.regions.length !== b.regions.length) return false;
  return (
    a.regions.every((r) => b.regions.some((q) => coverShare(r, q) >= 0.5)) &&
    b.regions.every((r) => a.regions.some((q) => coverShare(r, q) >= 0.5))
  );
}

/**
 * Group frames by their difference from the first frame of a scene (card 19.35). Groups keep the order of the frames;
 * a frame whose difference is like no other's is a group of one.
 *
 * @param diffs - The frames and their differences from the first frame of the scene, in the order of the pass.
 * @returns The groups of frame keys.
 */
export function groupBySameDifference<K>(diffs: readonly { key: K; difference: Difference }[]): K[][] {
  const groups: { first: Difference; keys: K[] }[] = [];
  for (const d of diffs) {
    const g = groups.find((x) => sameDifference(x.first, d.difference));
    if (g) g.keys.push(d.key);
    else groups.push({ first: d.difference, keys: [d.key] });
  }
  return groups.map((g) => g.keys);
}

/**
 * The frame a scene takes its image from by default (card 19.21): the first one without a foreign window over it and
 * without a tooltip; when every frame has one, the first.
 *
 * @param frames - The frames of the scene, the first first.
 * @returns The id of the frame.
 */
export function defaultImage(frames: readonly RecFrame[]): number {
  const clean = frames.find((f) => f.obscured.length === 0 && !f.windows.some((w) => w.kind === "tooltip"));
  return (clean ?? frames[0]).id;
}
