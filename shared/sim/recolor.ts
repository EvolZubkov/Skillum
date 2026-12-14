/**
 * @module shared/sim/recolor
 * @description Recolouring of a highlighted menu item or list row (v2-design.md, subsection 1.2,
 * kind 2; PLAN_sim_e6_model.md, decision Э6-5 and task 7): up to two pairs «was → becomes». A pixel
 * lying between the two source colours — the anti-aliased edge of a letter — gets the colour at the
 * same point between the new ones, so text smoothing survives; a pixel farther than the tolerance from
 * the segment of the source colours stays as it was, so a coloured icon beside the item is untouched.
 *
 * Works over a plain RGBA array (`ImageData.data` in the browser), so it is checked without a browser
 * and behaves the same on the web and in the package. The player cuts the item out on a `canvas`,
 * runs this and draws it back. Pure and framework-free.
 */
import type { Color } from "./contract";

/** Default tolerance: the RGB distance from the segment of the source colours. */
export const DEFAULT_TOLERANCE = 48;

/** One pair «was → becomes». */
export interface RecolorPair {
  from: Color;
  to: Color;
}

type Rgb = [number, number, number];

/**
 * Parses `#RGB` or `#RRGGBB`.
 *
 * @param color The colour as the format writes it.
 * @returns Its channels, or null when it is not a colour of the format.
 */
export function parseColor(color: Color): Rgb | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return null;
  const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
}

/**
 * Recolours an RGBA pixel array in place. Fully transparent pixels and the alpha channel are left
 * alone; pairs beyond the second are ignored (the checks refuse them).
 *
 * @param data RGBA bytes, four per pixel.
 * @param pairs One or two pairs «was → becomes».
 * @param tolerance Largest RGB distance from the source segment that is still recoloured.
 * @returns How many pixels changed colour; 0 when a colour of the pairs cannot be read.
 */
export function recolorPixels(data: Uint8ClampedArray | number[], pairs: readonly RecolorPair[], tolerance: number = DEFAULT_TOLERANCE): number {
  const used = pairs.slice(0, 2);
  if (!used.length) return 0;
  const from = used.map((p) => parseColor(p.from));
  const to = used.map((p) => parseColor(p.to));
  if (from.some((c) => c === null) || to.some((c) => c === null)) return 0;
  const a = from[0]!;
  const b = from[1] ?? a;
  const ta = to[0]!;
  const tb = to[1] ?? ta;
  const d: Rgb = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const limit2 = tolerance * tolerance;
  let changed = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const p: Rgb = [data[i] - a[0], data[i + 1] - a[1], data[i + 2] - a[2]];
    // The nearest point of the segment a → b, as its share t of the way.
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / len2));
    const e0 = p[0] - t * d[0];
    const e1 = p[1] - t * d[1];
    const e2 = p[2] - t * d[2];
    if (e0 * e0 + e1 * e1 + e2 * e2 > limit2) continue;
    for (let c = 0; c < 3; c++) data[i + c] = Math.round(ta[c] + t * (tb[c] - ta[c]));
    changed += 1;
  }
  return changed;
}
