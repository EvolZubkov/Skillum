/**
 * @module features/sim-editor/document/ids
 * @description Identifiers and names the editor issues itself: scene ids `scene-N` (decision 61, a
 * number is issued once per session and never reused), the `-2`, `-3` suffix of a copy (card 3.4),
 * the `_001`, `_002` suffix of a repeated image name in a gallery folder (decision 76), and the
 * natural order of file names, where `2` comes before `10` (card 2.2).
 */
import type { Scenario } from "@shared/sim/contract";

const collator = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

/**
 * Compares two names in natural order: digit runs as numbers, letters without regard to case.
 *
 * @param a - The first name.
 * @param b - The second name.
 * @returns A negative number, zero or a positive number, as `Array.prototype.sort` expects.
 */
export function naturalCompare(a: string, b: string): number {
  return collator.compare(a, b);
}

/**
 * The largest number `N` among ids `<prefix>N`.
 *
 * @param ids - The ids to look through.
 * @param prefix - The prefix, such as `scene-`.
 * @returns The largest number, 0 when there is none.
 */
export function maxSerial(ids: Iterable<string>, prefix: string): number {
  let max = 0;
  for (const id of ids) {
    if (!id.startsWith(prefix)) continue;
    const tail = id.slice(prefix.length);
    if (!/^\d+$/.test(tail)) continue;
    max = Math.max(max, Number(tail));
  }
  return max;
}

/**
 * Every scene id of the scenario, over all devices.
 *
 * @param s - The scenario.
 * @returns The ids.
 */
export function allSceneIds(s: Scenario): string[] {
  return s.variants.flatMap((v) => v.scenes.map((x) => x.id));
}

/**
 * The id of the next new scene: after the largest `scene-N` of the document and after the largest
 * number already issued in this session, so a deleted scene's number is not issued again.
 *
 * @param s - The scenario.
 * @param serial - The largest number issued in this session.
 * @returns The id, `scene-N`.
 */
export function nextSceneId(s: Scenario, serial: number): string {
  return `scene-${Math.max(maxSerial(allSceneIds(s), "scene-"), serial) + 1}`;
}

/**
 * The id of the next new image, `img-N`.
 *
 * @param s - The scenario.
 * @param extra - Ids already issued in the same edit.
 * @returns The id.
 */
export function nextMediaId(s: Scenario, extra: Iterable<string> = []): string {
  return `img-${Math.max(maxSerial(s.media.map((m) => m.id), "img-"), maxSerial(extra, "img-")) + 1}`;
}

/**
 * A free id for a copy: `form` → `form-2`, then `form-3`.
 *
 * @param base - The id of the original.
 * @param taken - The ids in use.
 * @returns The first free id with a numeric suffix.
 */
export function suffixedId(base: string, taken: ReadonlySet<string>): string {
  for (let n = 2; ; n += 1) {
    const id = `${base}-${n}`;
    if (!taken.has(id)) return id;
  }
}

/**
 * A free name in a gallery folder: the name itself, or the name with `_001`, `_002`.
 *
 * @param base - The wanted name.
 * @param taken - The names in the folder.
 * @returns The first free name.
 */
export function freeTitle(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 1; ; n += 1) {
    const title = `${base}_${String(n).padStart(3, "0")}`;
    if (!taken.has(title)) return title;
  }
}
