/**
 * @module features/sim-editor/document/selection
 * @description The one selection of the editor window (plan Э2, decision Э2-4): an object of the
 * scenario as the checks name it (`IssueWhere`), a section of the tree («Поля», «Сцены»…), or the
 * folder of a device inside «Сцены». The tree, the inspector, the menus and the problems panel all read
 * it; a string key of it is what the tree component keeps.
 */
import type { IssueWhere } from "@shared/sim/validate";

/** A section of the tree under the scenario root. */
export type TreeSection = "fields" | "operations" | "menus" | "devices" | "routes" | "scenes";

/**
 * What can be selected. An event of a scene in the «Реакции» tab (plan Э4, decisions Э4-3, Э4-12) — `enter`,
 * `zone:<id>`, `key:<id>`, `field:<field>` — is a place of the checks too.
 */
export type Selection =
  | IssueWhere
  | { kind: "section"; section: TreeSection }
  /** The folder of a device inside «Сцены», within a stage when the scenario has stages (decision 113). */
  | { kind: "sceneFolder"; device: string; stage?: string };

/**
 * A stable string of a selection, for tree keys and comparison.
 *
 * @param s - The selection.
 * @returns The key.
 */
export function selectionKey(s: Selection): string {
  return Object.entries(s).map(([k, v]) => `${k}=${String(v)}`).join("|");
}

/**
 * Whether two selections name the same object.
 *
 * @param a - The first.
 * @param b - The second.
 * @returns `true` when equal.
 */
export function sameSelection(a: Selection | null, b: Selection | null): boolean {
  if (!a || !b) return a === b;
  return selectionKey(a) === selectionKey(b);
}
