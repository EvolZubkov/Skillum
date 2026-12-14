/**
 * @module features/sim-editor/document/focus-order
 * @description The edit commands of the Tab order of a scene (plan Э7, task 4; card 7.2). The order is
 * `scene.focus.order` of `zone:<id>` and `field:<field>`; a scene without it walks the order `shared/sim/focus`
 * derives, so the first change writes the derived order down and edits it. «Фокус при входе» is a target of the
 * order, «Кнопка по умолчанию» a bare zone id of it; taking a target out of the order clears them when they name it,
 * so the checks never see a stale reference. An empty `focus` is not written.
 */
import type { Scenario, Scene, SceneFocus } from "@shared/sim/contract";
import { focusOrder, keyboardZone } from "@shared/sim/focus";
import { withSceneOf } from "./objects";

/** A row of «Порядок Tab». */
export interface FocusItem {
  /** `zone:<id>` or `field:<field>`. */
  target: string;
  kind: "zone" | "field";
  /** The zone title or the field title. */
  title: string;
}

/**
 * The title of a target of the order.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param target - `zone:<id>` or `field:<field>`.
 * @returns The row.
 */
export function focusItem(s: Scenario, scene: Scene, target: string): FocusItem {
  const id = target.slice(target.indexOf(":") + 1);
  if (target.startsWith("field:")) return { target, kind: "field", title: s.fields?.find((f) => f.id === id)?.title ?? id };
  const z = scene.zones?.find((x) => x.id === id);
  return { target, kind: "zone", title: z?.title ?? id };
}

/**
 * The Tab order of a scene as rows, written or derived.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @returns The rows in Tab order.
 */
export function focusItems(s: Scenario, scene: Scene): FocusItem[] {
  return focusOrder(scene).map((t) => focusItem(s, scene, t));
}

/**
 * What «Добавить в обход» offers: the editable field places and the zones a keyboard can use that are not in the order.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @returns The rows, fields first.
 */
export function focusCandidates(s: Scenario, scene: Scene): FocusItem[] {
  const order = new Set(focusOrder(scene));
  return [
    ...(scene.fields ?? []).filter((p) => p.editable !== false).map((p) => `field:${p.field}`),
    ...(scene.zones ?? []).filter(keyboardZone).map((z) => `zone:${z.id}`),
  ].filter((t) => !order.has(t)).map((t) => focusItem(s, scene, t));
}

/**
 * Writes the focus of a scene; an empty one is removed.
 *
 * @param sc - The scene.
 * @param focus - The new focus.
 * @returns The new scene, or `null` when nothing changes.
 */
function withFocus(sc: Scene, focus: SceneFocus): Scene | null {
  const next: SceneFocus = {};
  if (focus.order) next.order = focus.order;
  if (focus.initial !== undefined) next.initial = focus.initial;
  if (focus.default !== undefined) next.default = focus.default;
  if (JSON.stringify(next) === JSON.stringify(sc.focus ?? {})) return null;
  const out = { ...sc };
  if (Object.keys(next).length) out.focus = next;
  else delete out.focus;
  return out;
}

/**
 * Replaces the Tab order; `initial` and `default` outside the new order are cleared.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param order - The targets in Tab order.
 * @returns The new scenario or `null` for a repeat or no change.
 */
export function setFocusOrder(s: Scenario, device: string, scene: string, order: readonly string[]): Scenario | null {
  if (new Set(order).size !== order.length) return null;
  return withSceneOf(s, device, scene, (sc) => {
    const f = sc.focus ?? {};
    return withFocus(sc, {
      order: [...order],
      initial: f.initial !== undefined && order.includes(f.initial) ? f.initial : undefined,
      default: f.default !== undefined && order.includes(`zone:${f.default}`) ? f.default : undefined,
    });
  });
}

/**
 * «Добавить в обход»: the target goes to the end of the order.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param target - `zone:<id>` or `field:<field>`.
 * @returns The new scenario or `null` when it is in the order already.
 */
export function addToFocus(s: Scenario, device: string, scene: string, target: string): Scenario | null {
  const sc = s.variants.find((v) => v.id === device)?.scenes.find((x) => x.id === scene);
  if (!sc) return null;
  const order = focusOrder(sc);
  if (order.includes(target)) return null;
  return setFocusOrder(s, device, scene, [...order, target]);
}

/**
 * «Убрать из обхода».
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param target - The target.
 * @returns The new scenario or `null` when it is not in the order.
 */
export function removeFromFocus(s: Scenario, device: string, scene: string, target: string): Scenario | null {
  const sc = s.variants.find((v) => v.id === device)?.scenes.find((x) => x.id === scene);
  if (!sc) return null;
  const order = focusOrder(sc);
  if (!order.includes(target)) return null;
  return setFocusOrder(s, device, scene, order.filter((t) => t !== target));
}

/**
 * Moves a row of the order (dragging a row of «Порядок Tab»).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param from - The index of the row.
 * @param to - The index it takes.
 * @returns The new scenario or `null` for the same place.
 */
export function moveFocus(s: Scenario, device: string, scene: string, from: number, to: number): Scenario | null {
  const sc = s.variants.find((v) => v.id === device)?.scenes.find((x) => x.id === scene);
  if (!sc) return null;
  const order = focusOrder(sc);
  if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return null;
  const [t] = order.splice(from, 1);
  order.splice(to, 0, t);
  return setFocusOrder(s, device, scene, order);
}

/**
 * «Фокус при входе»: a target of the order, or `null` — «Нет фокуса».
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param target - The target or `null`.
 * @returns The new scenario or `null`.
 */
export function setFocusInitial(s: Scenario, device: string, scene: string, target: string | null): Scenario | null {
  return withSceneOf(s, device, scene, (sc) => {
    if (target !== null && !focusOrder(sc).includes(target)) return null;
    return withFocus(sc, { ...(sc.focus ?? {}), initial: target ?? undefined });
  });
}

/**
 * «Кнопка по умолчанию»: a zone of the order, or `null` — «Нет».
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param zone - The zone id or `null`.
 * @returns The new scenario or `null`.
 */
export function setFocusDefault(s: Scenario, device: string, scene: string, zone: string | null): Scenario | null {
  return withSceneOf(s, device, scene, (sc) => {
    if (zone !== null && !focusOrder(sc).includes(`zone:${zone}`)) return null;
    return withFocus(sc, { ...(sc.focus ?? {}), default: zone ?? undefined });
  });
}
