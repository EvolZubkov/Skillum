/**
 * @module features/sim-editor/document/selection
 * @description The one selection of the editor window (plan Э2, decision Э2-4): an object of the
 * scenario as the checks name it (`IssueWhere`), a section of the tree («Поля», «Сцены»…), or the
 * folder of a device inside «Сцены». The tree, the inspector, the menus and the problems panel all read
 * it; a string key of it is what the tree component keeps.
 */
import type { IssueWhere } from "@shared/sim/validate";

/** A section of the tree under the scenario root. */
export type TreeSection =
  | "fields" | "attributes" | "consoles" | "operations" | "menus" | "devices" | "routes" | "scenes"
  /** «Режимы» and «Команды» of a console (stage К2): the section names its console. */
  | "consoleModes" | "consoleCommands";

/**
 * What can be selected. An event of a scene in the «Реакции» tab (plan Э4, decisions Э4-3, Э4-12) — `enter`,
 * `zone:<id>`, `key:<id>`, `field:<field>` — is a place of the checks too.
 */
export type Selection =
  | IssueWhere
  /**
   * `device`: the folder of a device in «Маршруты» (card 10.2, decision 113); `console`: «Режимы» or «Команды» of a
   * console (stage К2).
   */
  | { kind: "section"; section: TreeSection; device?: string; console?: string }
  /** The folder of a device inside «Сцены», within a stage when the scenario has stages (decision 113). */
  | { kind: "sceneFolder"; device: string; stage?: string }
  /** «Порядок обхода» of a scene in «Навигация клавиатурой» (plan Э7, task 4; card 7.2). */
  | { kind: "focusOrder"; device: string; scene: string }
  /** An expanded level of a menu place: the picture of the submenu `level` opens, with its frames (card 7.4). */
  | { kind: "menuLevel"; device: string; scene: string; menu: string; level: string }
  /**
   * A milestone of a route: a transition selected on the map, or a flag on the second level of a scene (stage Э8;
   * cards 10.7, 10.16, 10.17).
   */
  | { kind: "milestone"; device: string; route: string; milestone: string }
  /**
   * A line of the «Переходы» view of the map: the pair of scenes joined by reactions, `a` before `b` in the order of the
   * device (card 10.33).
   */
  | { kind: "scenePair"; device: string; a: string; b: string }
  /**
   * A link of the layer «Показывать выходы со сцены»: one reaction «Перейти на сцену», «Завершить прогон» or «Провал»
   * of the scene — its event (`sourceKey` of `shared/sim/transitions`), its branch and its place in the list (card 6.17).
   */
  | { kind: "exit"; device: string; scene: string; source: string; branch: number | "otherwise"; effect: number }
  /**
   * A command of a console dictionary: `command` — its address, `<command>` or `<command>/<subcommand>` (stage К2,
   * cards 17.3–17.5). The console itself and its modes are the `console` place of the checks.
   */
  | { kind: "consoleCommand"; console: string; command: string }
  /**
   * A command of the session graph (stage К2, cards 17.6, 17.9, 17.10): `command` — its dictionary address in `mode`
   * (absent — the card «Во всех режимах»); `to` — the arrow by which it moves the session into that mode, absent — the
   * command on the spot.
   */
  | { kind: "consoleScope"; console: string; mode?: string; command: string; to?: string };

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
