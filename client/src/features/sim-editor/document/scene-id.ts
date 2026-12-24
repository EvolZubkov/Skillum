/**
 * @module features/sim-editor/document/scene-id
 * @description Changing the id of a scene (card 4.1; decisions 72, 78; plan Э3, decision Э3-11). The id is unique
 * within the scenario; when it changes, every reference to the scene follows in the same edit — the start of its
 * device, the transitions `goto` of the reactions of its device and of the scenario's menus, the milestones and
 * traps of its routes (`scene`) and the arrows `in:<scene>` and `out:<scene>` — and the window reports how many
 * references it rewrote: «Ссылок обновлено: N · Отменить».
 */
import type { Scenario, Variant } from "@shared/sim/contract";
import { allSceneIds } from "./ids";

/** An id of the scenario format: `$defs/id` of scenario.schema.json. */
export const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Why a new scene id is refused; the window shows it under the field. */
export type SceneIdError = "empty" | "taken" | "format";

/** The texts of {@link SceneIdError} under the field «Идентификатор». */
export const SCENE_ID_ERRORS: Record<SceneIdError, string> = {
  empty: "Идентификатор не может быть пустым",
  taken: "Такой идентификатор уже есть в сценарии",
  format: "Только латинские буквы, цифры, «-» и «_», не длиннее 64 знаков",
};

/**
 * Checks a new scene id.
 *
 * @param s - The scenario.
 * @param scene - The current id.
 * @param id - The new id.
 * @returns The error, or `null` when the id can be used (the same id included).
 */
export function sceneIdError(s: Scenario, scene: string, id: string): SceneIdError | null {
  const next = id.trim();
  if (!next) return "empty";
  if (next === scene) return null;
  if (!ID_PATTERN.test(next)) return "format";
  return allSceneIds(s).includes(next) ? "taken" : null;
}

/**
 * Rewrites references to a scene inside a value.
 *
 * @param value - A part of the scenario.
 * @param from - The old id.
 * @param to - The new id.
 * @param key - The key the value sits under.
 * @returns The rewritten part and the number of references rewritten.
 */
function rewrite(value: unknown, from: string, to: string, key = ""): { value: unknown; count: number } {
  if (typeof value === "string") {
    if ((key === "goto" || key === "scene") && value === from) return { value: to, count: 1 };
    if ((key === "from" || key === "to") && (value === `in:${from}` || value === `out:${from}`)) {
      return { value: `${value.slice(0, value.indexOf(":") + 1)}${to}`, count: 1 };
    }
    return { value, count: 0 };
  }
  if (Array.isArray(value)) {
    let count = 0;
    const out = value.map((v) => {
      const r = rewrite(v, from, to, key);
      count += r.count;
      return r.value;
    });
    return { value: out, count };
  }
  if (value && typeof value === "object") {
    let count = 0;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const r = rewrite(v, from, to, k);
      count += r.count;
      out[k] = r.value;
    }
    return { value: out, count };
  }
  return { value, count: 0 };
}

/**
 * Changes the id of a scene and rewrites the references to it.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The current id.
 * @param id - The new id.
 * @returns The new scenario and the number of references rewritten, or `null` when the id is refused or the same.
 */
export function renameSceneId(s: Scenario, device: string, scene: string, id: string): { scenario: Scenario; count: number } | null {
  const next = id.trim();
  if (next === scene || sceneIdError(s, scene, next) !== null) return null;
  const vi = s.variants.findIndex((v) => v.id === device);
  const v = s.variants[vi];
  if (!v || !v.scenes.some((x) => x.id === scene)) return null;
  let count = 0;
  const scenes = v.scenes.map((x) => {
    const r = rewrite(x, scene, next);
    count += r.count;
    const out = r.value as typeof x;
    return x.id === scene ? { ...out, id: next } : out;
  });
  let routes = v.routes;
  if (routes) {
    const r = rewrite(routes, scene, next);
    count += r.count;
    routes = r.value as Variant["routes"];
  }
  let start = v.start;
  if (start === scene) {
    start = next;
    count += 1;
  }
  const variants = s.variants.slice();
  variants[vi] = { ...v, scenes, start, ...(routes ? { routes } : {}) };
  let menus = s.menus;
  if (menus) {
    const r = rewrite(menus, scene, next);
    count += r.count;
    menus = r.value as Scenario["menus"];
  }
  return { scenario: { ...s, variants, ...(menus ? { menus } : {}) }, count };
}
