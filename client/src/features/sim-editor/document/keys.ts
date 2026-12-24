/**
 * @module features/sim-editor/document/keys
 * @description The edit commands of stage Э4 on the key bindings of a scene (plan Э4, decisions Э4-1, Э4-14; cards
 * 7.1, 7.10). A key binding has keys, an optional title and hint; its reactions are edited as the reactions of any
 * event (`reactions`). A repeat of a combination on the scene is written — the window shows the error «На сцене уже
 * есть …» (decision Э4-21) — so these commands do not refuse it; {@link keysTaken} tells the window.
 */
import type { KeyBinding, Scenario } from "@shared/sim/contract";
import { patchObject } from "./fields";
import { maxSerial } from "./ids";
import { sceneOf, withSceneOf } from "./objects";

/** The prefix of the ids of new key bindings. */
const KEY_PREFIX = "key-";

/** The properties of a key binding the inspector edits; `undefined` removes one. */
export type KeyPatch = Partial<Pick<KeyBinding, "keys" | "title" | "hint" | "cost">>;

/**
 * Adds a key binding to a scene.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param keys - The combination, e.g. `Ctrl+S`.
 * @returns The new scenario and the id, or `null`.
 */
export function addKey(s: Scenario, device: string, scene: string, keys: string): { scenario: Scenario; id: string } | null {
  if (!keys.trim()) return null;
  const ids = s.variants.flatMap((v) => v.scenes.flatMap((x) => (x.keys ?? []).map((k) => k.id)));
  const id = `${KEY_PREFIX}${maxSerial(ids, KEY_PREFIX) + 1}`;
  const scenario = withSceneOf(s, device, scene, (sc) => ({ ...sc, keys: [...(sc.keys ?? []), { id, keys: keys.trim() }] }));
  return scenario && { scenario, id };
}

/**
 * Changes properties of a key binding. Empty keys are refused; an empty title or hint is not written.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param id - The key binding id.
 * @param patch - The properties.
 * @returns The new scenario or `null`.
 */
export function setKeyProps(s: Scenario, device: string, scene: string, id: string, patch: KeyPatch): Scenario | null {
  if ("keys" in patch && !patch.keys?.trim()) return null;
  if (patch.cost !== undefined && !(Number.isFinite(patch.cost) && patch.cost >= 0)) return null;
  return withSceneOf(s, device, scene, (sc) => {
    const i = sc.keys?.findIndex((k) => k.id === id) ?? -1;
    if (i < 0) return null;
    const p: KeyPatch = { ...patch };
    if (p.keys !== undefined) p.keys = p.keys.trim();
    if (p.title !== undefined && !p.title.trim()) p.title = undefined;
    if (p.hint !== undefined && !p.hint.trim()) p.hint = undefined;
    const keys = sc.keys!.slice();
    keys[i] = patchObject<KeyBinding>(keys[i], p);
    return { ...sc, keys };
  });
}

/**
 * Removes a key binding with its reactions.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param id - The key binding id.
 * @returns The new scenario or `null`.
 */
export function removeKey(s: Scenario, device: string, scene: string, id: string): Scenario | null {
  return withSceneOf(s, device, scene, (sc) => {
    if (!sc.keys?.some((k) => k.id === id)) return null;
    return { ...sc, keys: sc.keys.filter((k) => k.id !== id) };
  });
}

/**
 * The other key binding of the scene with the same combination, if any (decision Э4-21).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param keys - The combination.
 * @param self - The key binding being edited.
 * @returns The binding that has it already, or `undefined`.
 */
export function keysTaken(s: Scenario, device: string, scene: string, keys: string, self?: string): KeyBinding | undefined {
  const want = keys.trim().toLowerCase();
  return sceneOf(s, device, scene)?.keys?.find((k) => k.id !== self && k.keys.trim().toLowerCase() === want);
}
