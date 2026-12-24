/**
 * @module shared/sim/focus
 *
 * Focus and the Tab order of a scene (`docs/specs/sim-scenario/exchange-format.md`, section 5.4;
 * `v2-design.md`, subsection 1.1; PLAN_sim_e6_model.md, Э6-2 and Э6-3).
 *
 * - The order is `scene.focus.order` (`zone:<id>`, `field:<field>`); without it Tab walks the
 *   field places in array order, then the zones a keyboard can use (Э6-2).
 * - A zone takes focus when its action is a click or a double click and it copies no text: hover,
 *   drag and a right click cannot be done from the keyboard.
 * - The group of options of a choice field is ONE item of the order; inside it the arrows walk the
 *   options and choose each one passed.
 * - `focus.default` is a bare zone id: Enter in a field commits it and uses that zone (Э6-3).
 *
 * Menu items never enter the order: the open menu keeps its own highlight.
 *
 * Pure and framework-free: the engine, the optimum search and the checks share it.
 */
import type { FieldDef, Scene, Zone } from "./contract";

/** Can a zone be used from the keyboard: a click or a double click, not a copyable text? */
export function keyboardZone(z: Zone): boolean {
  const action = z.action ?? "click";
  return z.copyText === undefined && (action === "click" || action === "dblclick");
}

/**
 * The Tab order of a scene as written or derived.
 *
 * @param scene The scene.
 * @returns `zone:<id>`, `field:<field>` and `console:<console>` targets in Tab order: fields, consoles, zones.
 */
export function focusOrder(scene: Scene): string[] {
  if (scene.focus?.order) return scene.focus.order.slice();
  return [
    ...(scene.fields ?? []).filter((p) => p.editable !== false).map((p) => `field:${p.field}`),
    ...(scene.consoles ?? []).filter((p) => p.editable !== false).map((p) => `console:${p.console}`),
    ...(scene.zones ?? []).filter(keyboardZone).map((z) => `zone:${z.id}`),
  ];
}

/**
 * The next target of a Tab or Shift+Tab press.
 *
 * @param order The order of the scene.
 * @param current The focused target, or `null`.
 * @param back Shift+Tab.
 * @param usable Can a target take focus now (shown, active, editable).
 * @returns The new target; `null` — nothing in the order can take focus.
 */
export function nextFocus(order: string[], current: string | null, back: boolean, usable: (target: string) => boolean): string | null {
  const live = order.filter(usable);
  if (!live.length) return null;
  const at = current === null ? -1 : live.indexOf(current);
  if (at < 0) return back ? live[live.length - 1] : live[0];
  const step = back ? -1 : 1;
  return live[(at + step + live.length) % live.length];
}

/**
 * The option an arrow moves to inside a choice group: the neighbour of the chosen one, from the
 * last back to the first; without a chosen option an arrow moves from the first one.
 *
 * @param def The choice field.
 * @param value Its current value.
 * @param back Up or Left.
 * @returns The option value, or `null` for a field without options.
 */
export function nextOption(def: FieldDef, value: unknown, back: boolean): string | null {
  const options = def.options ?? [];
  if (!options.length) return null;
  const at = Math.max(0, options.findIndex((o) => o.value === value));
  const step = back ? -1 : 1;
  return options[(at + step + options.length) % options.length].value;
}

/** Is the key an arrow? */
export function isArrow(key: string): boolean {
  return key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight";
}

/** Does an arrow go back (Up, Left)? */
export function arrowBack(key: string): boolean {
  return key === "ArrowUp" || key === "ArrowLeft";
}
