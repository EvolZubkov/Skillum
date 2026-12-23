/**
 * @module features/sim-editor/canvas/field-stack
 * @description Where a field place stands among the elements of a scene on the editor's canvas — the same rule the
 * participant's player follows (`fieldStacking`, `shared/sim/diff`): a field sits right above its form, the smallest
 * element that holds it, so a dialog drawn after the form covers it, and a field of a hidden form is hidden with it.
 * An object bound to an element (`element` of a zone or of a field place, decision 58) is hidden with that element.
 *
 * The canvas shows an element the participant would not see while it is selected (a hidden element), so an element
 * counts as shown when it is not hidden or is selected — what the canvas actually draws.
 */
import type { FieldPlacement, Scenario, Scene } from "@shared/sim/contract";
import { fieldStacking, type FieldStacking } from "@shared/sim/diff";
import type { ObjectRef } from "../document/objects";

/**
 * Is an element of the scene drawn on the canvas: not hidden, or selected.
 *
 * @param scene - The scene.
 * @param id - The element's id.
 * @param isSelected - Whether an object is selected.
 * @returns `true` when the canvas draws the element.
 */
export function elementShown(scene: Scene, id: string, isSelected: (r: ObjectRef) => boolean): boolean {
  const el = (scene.elements ?? []).find((e) => e.id === id);
  return !!el && (!el.hidden || isSelected({ kind: "element", id }));
}

/**
 * Is an object bound to an element out of sight with it: its element is hidden, and the object itself is not selected
 * (a selected one stays, so that the author can edit it from the tree).
 *
 * The element's own selection does not count here. Hiding is done on the selected element — «Скрыто» in its
 * properties or menu — and the canvas keeps drawing it, faded, while it stays selected; were that drawing to count,
 * its zones would not react to the hiding at all.
 *
 * @param scene - The scene.
 * @param owner - The element the object belongs to; absent — the object belongs to the scene.
 * @param self - The object.
 * @param isSelected - Whether an object is selected.
 * @returns `true` when the canvas does not draw the object and clicks pass it.
 */
export function hiddenWithOwner(scene: Scene, owner: string | undefined, self: ObjectRef, isSelected: (r: ObjectRef) => boolean): boolean {
  if (owner === undefined || isSelected(self)) return false;
  const el = (scene.elements ?? []).find((e) => e.id === owner);
  return !el || !!el.hidden;
}

/**
 * The stacking of a field place on the canvas.
 *
 * @param s - The scenario: its media give the sizes of the elements.
 * @param scene - The scene of the place.
 * @param place - The field place.
 * @param isSelected - Whether an object is selected: a selected hidden element is drawn, so it counts as shown.
 * @returns The host element's index, whether the host is shown and whether a later shown element covers the place.
 */
export function placeStacking(s: Scenario, scene: Scene, place: FieldPlacement, isSelected: (r: ObjectRef) => boolean): FieldStacking {
  const media = new Map(s.media.map((m) => [m.id, m]));
  return fieldStacking(scene, place, media, (id) => elementShown(scene, id, isSelected));
}

/**
 * Is the place out of the participant's sight on this scene: under a dialog drawn after its form, or on a hidden form.
 *
 * @param st - The stacking of the place.
 * @returns `true` when the participant does not see the place.
 */
export function isPlaceCovered(st: FieldStacking): boolean {
  return st.covered || !st.shown;
}
