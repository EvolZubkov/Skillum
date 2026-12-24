/**
 * @module features/sim-editor/document/commands
 * @description The edit commands of stage Э2 on the scenes of a device and on uploaded screenshots.
 * Every command is a pure function: it takes the document and returns a new one, sharing what it
 * did not change, or `null` when it does not apply (nothing to change, an unknown scene, an edge).
 * A `null` never enters the history. References to a deleted object are left as they are: the
 * problems panel names them (decision 106 and the «Проблемы» section of editor-screens.md).
 */
import type { Scenario, Scene, Variant } from "@shared/sim/contract";
import { SCREENSHOT_ELEMENT_ID } from "@shared/sim/presets";
import { allSceneIds, freeTitle, maxSerial, naturalCompare, nextMediaId, nextSceneId, suffixedId } from "./ids";

/** The title of a scene added with «Добавить сцену». */
export const NEW_SCENE_TITLE = "Новая сцена";

/** The id of the background element a scene made from a screenshot gets. */
export const BACKGROUND_ELEMENT_ID = SCREENSHOT_ELEMENT_ID;

/** A screenshot already stored in the media library. */
export interface Screenshot {
  /** The file name without extension. */
  title: string;
  /** The media-library address. */
  file: string;
  w: number;
  h: number;
}

/** The result of a command that creates scenes. */
export interface Created<T = string> {
  scenario: Scenario;
  created: T;
}

/**
 * Applies a change to one device, copying the scenario and the variant on the way.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param fn - Builds the new variant from the current one; `null` — the command does not apply.
 * @returns The new scenario or `null`.
 */
function withVariant(s: Scenario, device: string, fn: (v: Variant) => Variant | null): Scenario | null {
  const i = s.variants.findIndex((v) => v.id === device);
  if (i < 0) return null;
  const next = fn(s.variants[i]);
  if (!next) return null;
  const variants = s.variants.slice();
  variants[i] = next;
  return { ...s, variants };
}

/**
 * The start the device gets once its scene list changed: kept while it names a scene, otherwise the
 * first scene. A device without scenes keeps it — the problems panel reports «нет сцен».
 *
 * @param start - The current start.
 * @param scenes - The new scene list.
 * @returns The start.
 */
function keepStart(start: string, scenes: Scene[]): string {
  return scenes.length === 0 || scenes.some((x) => x.id === start) ? start : scenes[0].id;
}

/**
 * Turns uploaded screenshots into images of the gallery root and scenes of the device (cards 2.1,
 * 2.2; decisions 61, 76, 94). Screenshots take natural order by name; each becomes an image named
 * after the file (`_001` on a repeat in the root) and a scene of the same name with the image as
 * its background. The scenes go to the end, or at `at` — the place of a rejected file the author
 * replaced. The first scene becomes the start when the device has none. One call is one edit.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param shots - The stored screenshots.
 * @param opts - `at`: the index to insert at; `serial`: the largest scene number issued in the session.
 * @returns The new scenario and the ids of the new scenes in order.
 */
export function loadScreenshots(
  s: Scenario, device: string, shots: readonly Screenshot[], opts: { at?: number; serial?: number },
): Created<string[]> {
  const sorted = shots.slice().sort((a, b) => naturalCompare(a.title, b.title));
  const rootTitles = new Set(s.media.filter((m) => m.folder === undefined).map((m) => m.title));
  const media = s.media.slice();
  const mediaIds: string[] = [];
  const scenes: Scene[] = [];
  let serial = Math.max(opts.serial ?? 0, maxSerial(allSceneIds(s), "scene-"));
  const created: string[] = [];
  for (const shot of sorted) {
    const id = nextMediaId(s, mediaIds);
    mediaIds.push(id);
    const title = freeTitle(shot.title, rootTitles);
    rootTitles.add(title);
    media.push({ id, title, file: shot.file, w: shot.w, h: shot.h });
    serial += 1;
    const sceneId = `scene-${serial}`;
    created.push(sceneId);
    scenes.push({ id: sceneId, title: shot.title, elements: [{ id: BACKGROUND_ELEMENT_ID, media: id, x: 0, y: 0 }] });
  }
  const scenario = withVariant({ ...s, media }, device, (v) => {
    const list = v.scenes.slice();
    const at = opts.at === undefined ? list.length : Math.max(0, Math.min(opts.at, list.length));
    list.splice(at, 0, ...scenes);
    return { ...v, scenes: list, start: keepStart(v.start, list) };
  });
  return { scenario: scenario ?? s, created: scenario ? created : [] };
}

/**
 * Adds an empty scene «Новая сцена» after the selected scene, or at the end. It takes the stage of
 * the scene it follows.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param opts - `after`: the selected scene; `serial`: the largest scene number issued in the session.
 * @returns The new scenario and the new scene id, or `null` for an unknown device.
 */
export function addScene(s: Scenario, device: string, opts: { after?: string; serial: number }): Created | null {
  const id = nextSceneId(s, opts.serial);
  const scenario = withVariant(s, device, (v) => {
    const list = v.scenes.slice();
    const i = opts.after === undefined ? -1 : list.findIndex((x) => x.id === opts.after);
    const prev = i >= 0 ? list[i] : undefined;
    const scene: Scene = { id, title: NEW_SCENE_TITLE };
    if (prev?.stage !== undefined) scene.stage = prev.stage;
    list.splice(i >= 0 ? i + 1 : list.length, 0, scene);
    return { ...v, scenes: list, start: keepStart(v.start, list) };
  });
  return scenario ? { scenario, created: id } : null;
}

/**
 * Applies a change to one scene of a device.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param fn - Builds the new scene; `null` — the command does not apply.
 * @returns The new scenario or `null`.
 */
function withScene(s: Scenario, device: string, scene: string, fn: (x: Scene) => Scene | null): Scenario | null {
  return withVariant(s, device, (v) => {
    const i = v.scenes.findIndex((x) => x.id === scene);
    if (i < 0) return null;
    const next = fn(v.scenes[i]);
    if (!next) return null;
    const scenes = v.scenes.slice();
    scenes[i] = next;
    return { ...v, scenes };
  });
}

/**
 * Renames a scene. An empty name or the same name does not apply.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param title - The new name.
 * @returns The new scenario or `null`.
 */
export function renameScene(s: Scenario, device: string, scene: string, title: string): Scenario | null {
  const t = title.trim();
  if (!t) return null;
  return withScene(s, device, scene, (x) => (x.title === t ? null : { ...x, title: t }));
}

/**
 * Makes a scene the start of its device. The start scene itself does not apply.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @returns The new scenario or `null`.
 */
export function setStartScene(s: Scenario, device: string, scene: string): Scenario | null {
  return withVariant(s, device, (v) =>
    v.start === scene || !v.scenes.some((x) => x.id === scene) ? null : { ...v, start: scene });
}

/**
 * Deletes a scene (decision 106). When it was the start, the next scene becomes the start, and for
 * the last one the previous scene. References to it from other scenes and routes stay; the problems
 * panel names them. The confirmation dialog belongs to the window (decision 65).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @returns The new scenario or `null`.
 */
export function deleteScene(s: Scenario, device: string, scene: string): Scenario | null {
  return withVariant(s, device, (v) => {
    const i = v.scenes.findIndex((x) => x.id === scene);
    if (i < 0) return null;
    const scenes = v.scenes.filter((x) => x.id !== scene);
    let start = v.start;
    if (start === scene && scenes.length > 0) start = (scenes[i] ?? scenes[i - 1]).id;
    return { ...v, scenes, start };
  });
}

/**
 * Every id of the given kind of scene objects over the scenario.
 *
 * @param s - The scenario.
 * @param pick - Takes the ids from one scene.
 * @returns The ids.
 */
function scenarioIds(s: Scenario, pick: (x: Scene) => string[]): Set<string> {
  return new Set(s.variants.flatMap((v) => v.scenes.flatMap(pick)));
}

/**
 * Replaces the zone references inside a copied scene: `zone:<id>` in reactions and focus, and the
 * bare id in a zone's `drop`.
 *
 * @param value - A part of the copy.
 * @param zones - Old zone id to new zone id.
 * @returns The part with references replaced.
 */
function remapZones(value: unknown, zones: ReadonlyMap<string, string>): unknown {
  if (typeof value === "string") {
    if (value.startsWith("zone:")) {
      const next = zones.get(value.slice("zone:".length));
      return next === undefined ? value : `zone:${next}`;
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((x) => remapZones(x, zones));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      // The rows of a context menu are keyed by their zones (decision 111).
      const rows = k === "rows" && typeof (value as { menu?: unknown }).menu === "string" && v && typeof v === "object" && !Array.isArray(v);
      out[k] = rows ? Object.fromEntries(Object.entries(v).map(([z, own]) => [zones.get(z) ?? z, remapZones(own, zones)])) : remapZones(v, zones);
    }
    return out;
  }
  return value;
}

/**
 * Duplicates a scene right after it (card 3.4). The copy keeps the name; the scene, its zones and
 * its key bindings get new ids (`form` → `form-2`), and references inside the copy follow its own
 * zones. Elements and field places keep their ids: they are unique within a scene only.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @returns The new scenario and the copy's id, or `null`.
 */
export function duplicateScene(s: Scenario, device: string, scene: string): Created | null {
  const v = s.variants.find((x) => x.id === device);
  const src = v?.scenes.find((x) => x.id === scene);
  if (!v || !src) return null;
  const id = suffixedId(scene, new Set(allSceneIds(s)));
  const zoneIds = scenarioIds(s, (x) => (x.zones ?? []).map((z) => z.id));
  const keyIds = scenarioIds(s, (x) => (x.keys ?? []).map((k) => k.id));
  const zones = new Map<string, string>();
  for (const z of src.zones ?? []) {
    const next = suffixedId(z.id, zoneIds);
    zoneIds.add(next);
    zones.set(z.id, next);
  }
  const copy = remapZones(JSON.parse(JSON.stringify(src)), zones) as Scene;
  copy.id = id;
  for (const z of copy.zones ?? []) {
    z.id = zones.get(z.id) ?? z.id;
    if (z.drop !== undefined) z.drop = zones.get(z.drop) ?? z.drop;
  }
  for (const k of copy.keys ?? []) {
    const next = suffixedId(k.id, keyIds);
    keyIds.add(next);
    k.id = next;
  }
  const scenario = withVariant(s, device, (x) => {
    const scenes = x.scenes.slice();
    scenes.splice(scenes.findIndex((y) => y.id === scene) + 1, 0, copy);
    return { ...x, scenes };
  });
  return scenario ? { scenario, created: id } : null;
}

/**
 * Moves a scene one place up (`-1`) or down (`1`) in the tree (decision 66). Within a stage it swaps
 * with its neighbour; at the edge of a stage it passes into the adjacent stage, empty or not, as its
 * last scene going up and its first going down. At the edge of the first or last stage, and at the
 * ends of a device without stages, the command does not apply.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param dir - `-1` up, `1` down.
 * @returns The new scenario or `null`.
 */
export function moveScene(s: Scenario, device: string, scene: string, dir: -1 | 1): Scenario | null {
  return withVariant(s, device, (v) => {
    const at = v.scenes.findIndex((x) => x.id === scene);
    if (at < 0) return null;
    const self = v.scenes[at];
    const group = v.scenes.map((x, i) => ({ x, i })).filter(({ x }) => x.stage === self.stage);
    const pos = group.findIndex(({ i }) => i === at);
    const neighbour = group[pos + dir];
    const scenes = v.scenes.slice();
    if (neighbour) {
      scenes[at] = neighbour.x;
      scenes[neighbour.i] = self;
      return { ...v, scenes };
    }
    const stages = s.stages ?? [];
    const si = self.stage === undefined ? -1 : stages.findIndex((st) => st.id === self.stage);
    const target = si < 0 ? undefined : stages[si + dir];
    if (!target) return null;
    scenes.splice(at, 1);
    const moved: Scene = { ...self, stage: target.id };
    const inTarget = scenes.map((x, i) => ({ x, i })).filter(({ x }) => x.stage === target.id);
    let to = at;
    if (inTarget.length > 0) to = dir < 0 ? inTarget[inTarget.length - 1].i + 1 : inTarget[0].i;
    scenes.splice(to, 0, moved);
    return { ...v, scenes };
  });
}
