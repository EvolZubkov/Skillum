/**
 * @module features/sim-editor/document/devices
 * @description Edit commands on the devices of a scenario (step Р2; cards 9.2 – 9.9; decisions 113, 114, Э7-5, Э7-6).
 * A device is a `variants[]` entry with its own scenes and routes; stages, fields, operations and menu descriptions
 * are common. Copying scenes between devices gives every scene, zone, key binding and route a new id — ids are unique
 * over the whole scenario — and moves references inside the copies to the copies. A menu item whose description goes
 * to a copied scene gets an override on the copy's menu place that goes to the copy instead (decision Э7-5). Every
 * command is a pure function that returns a new document, or `null` when it does not apply.
 */
import type { MenuDef, MenuPlace, Reactions, Route, Scenario, Scene, Variant } from "@shared/sim/contract";
import { DEFAULT_SCALE, DESKTOP_PRESETS, presetByKey, SCREENSHOT_ELEMENT_ID } from "@shared/sim/presets";
import { menuDefs, placeMenus } from "@shared/sim/menus";
import { nextSceneId, suffixedId } from "./ids";

/** What happens to the markup of copies on a screen of another size (cards 9.5, 9.8, 9.9). */
export type LayoutMode = "recalc" | "keep" | "clear";

/** A stage key of the copy dialog: a stage id, or `null` for the scenes of a scenario without stages. */
export type StageKey = string | null;

/** What «Скопировать из устройства» copies (card 9.5). */
export interface DeviceCopy {
  /** The source device. */
  from: string;
  /** The receiving device. */
  to: string;
  /** The stages whose scenes are copied. */
  stages: readonly StageKey[];
  /** Copy the source's routes too, without milestones on scenes left out. */
  routes: boolean;
  /** The markup of copies on a screen of another size. */
  layout: LayoutMode;
  /** «Заменить»: the receiver's scenes of the chosen stages go first, with their milestones. */
  replace: boolean;
}

/** The result of a copy: the new document and the ids of the new scenes in tree order. */
export interface Copied {
  scenario: Scenario;
  scenes: string[];
}

/** How much markup a set of scenes carries (card 9.9). */
export interface LayoutCount {
  zones: number;
  fields: number;
  elements: number;
  keys: number;
}

/** Property names whose string values name a scene, a zone, a key binding or a route. */
const REFERENCES = new Set(["id", "start", "goto", "scene", "zone", "key", "default", "initial", "from", "to", "show", "hide", "toggle", "order", "on", "drop"]);

/** Property names under which reactions sit: their numbers are not geometry. */
const NOT_GEOMETRY = new Set(["branches", "otherwise", "onEnter", "onCommit", "override", "close", "when", "style", "frame"]);

/**
 * The preset keys the scenario's devices already use: devices are unique by preset (card 9.2).
 *
 * @param s - The scenario.
 * @returns The keys, `custom` excluded.
 */
export function usedPresets(s: Scenario): Set<string> {
  return new Set(s.variants.map((v) => v.preset).filter((k) => k !== "custom"));
}

/**
 * Adds a device from a desktop preset (card 9.2): its title, screen, density and default scale limits, no scenes.
 * A preset already used is refused.
 *
 * @param s - The scenario.
 * @param key - The preset key.
 * @returns The new scenario and the device id, or `null`.
 */
export function addDevice(s: Scenario, key: string): { scenario: Scenario; id: string } | null {
  const preset = presetByKey(key);
  if (!preset || usedPresets(s).has(key)) return null;
  const taken = new Set(s.variants.map((v) => v.id));
  const id = taken.has(key) ? suffixedId(key, taken) : key;
  const device: Variant = {
    id, title: preset.title, preset: preset.key, type: preset.type, screen: { ...preset.screen }, dpr: preset.dpr,
    // The start names the first scene to come, as in a new scenario (card 2.1).
    scale: { ...DEFAULT_SCALE }, start: nextSceneId(s, 0), scenes: [],
  };
  return { scenario: { ...s, variants: [...s.variants, device] }, id };
}

/**
 * Moves a device in the list: the order is the priority of the player's choice (cards 9.1, 9.2).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param to - The new index.
 * @returns The new scenario, or `null` for an unknown device or no move.
 */
export function moveDevice(s: Scenario, device: string, to: number): Scenario | null {
  const from = s.variants.findIndex((v) => v.id === device);
  const at = Math.max(0, Math.min(to, s.variants.length - 1));
  if (from < 0 || from === at) return null;
  const variants = s.variants.slice();
  const [moved] = variants.splice(from, 1);
  variants.splice(at, 0, moved);
  return { ...s, variants };
}

/**
 * The stage size of a device: the screen times the density, the size of its screenshots.
 *
 * @param v - The device.
 * @returns Width and height in stage pixels.
 */
function stageSize(v: Pick<Variant, "screen" | "dpr">): { w: number; h: number } {
  return { w: Math.round(v.screen.w * (v.dpr ?? 1)), h: Math.round(v.screen.h * (v.dpr ?? 1)) };
}

/**
 * Do two devices have screenshots of the same size? Then the copy dialog has no «Разметка» group (card 9.5).
 *
 * @param a - One device.
 * @param b - The other.
 * @returns Whether the stage sizes match.
 */
export function sameStage(a: Pick<Variant, "screen" | "dpr">, b: Pick<Variant, "screen" | "dpr">): boolean {
  const x = stageSize(a);
  const y = stageSize(b);
  return x.w === y.w && x.h === y.h;
}

/**
 * Scales the geometry of a part of a scene: `x`, `w` by `kx`; `y`, `h` by `ky`; polygon points, `[x, y, w, h]`
 * frames and corner radii, rounded to whole pixels. Reactions, styles and conditions are left alone.
 *
 * @param node - The part.
 * @param kx - The horizontal ratio.
 * @param ky - The vertical ratio.
 * @param key - The property the part sits under.
 * @returns The scaled part.
 */
function scaled(node: unknown, kx: number, ky: number, key = ""): unknown {
  const r = (n: number) => Math.round(n);
  if (key === "points" && Array.isArray(node)) return node.map((p) => (Array.isArray(p) ? [r(p[0] * kx), r(p[1] * ky)] : p));
  if ((key === "mark" || key === "hit") && Array.isArray(node) && node.length === 4) {
    return [r(node[0] * kx), r(node[1] * ky), r(node[2] * kx), r(node[3] * ky)];
  }
  if (Array.isArray(node)) return node.map((x) => scaled(x, kx, ky, key));
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      if (NOT_GEOMETRY.has(k)) out[k] = v;
      else if (typeof v === "number" && (k === "x" || k === "w")) out[k] = r(v * kx);
      else if (typeof v === "number" && (k === "y" || k === "h")) out[k] = r(v * ky);
      else if (typeof v === "number" && k === "radius") out[k] = r(v * Math.min(kx, ky));
      else out[k] = scaled(v, kx, ky, k);
    }
    return out;
  }
  return node;
}

/**
 * Scales a scene's markup to a screen of another size (cards 9.5, 9.8). The screenshot element keeps its place and
 * its own image size: screenshots are copied as they are (decision 114). Other elements shown at their image's own
 * size get that size scaled, so they keep their share of the screen.
 *
 * @param scene - The scene.
 * @param kx - The horizontal ratio.
 * @param ky - The vertical ratio.
 * @param media - The scenario's images, for elements without their own size.
 * @returns The scaled scene.
 */
export function scaleScene(scene: Scene, kx: number, ky: number, media: Scenario["media"] = []): Scene {
  const sized: Scene = {
    ...scene,
    ...(scene.elements ? {
      elements: scene.elements.map((e) => {
        const m = media.find((x) => x.id === e.media);
        return e.id === SCREENSHOT_ELEMENT_ID || !m ? e : { ...e, w: e.w ?? m.w, h: e.h ?? m.h };
      }),
    } : {}),
  };
  const out = scaled(sized, kx, ky) as Scene;
  const shot = scene.elements?.find((e) => e.id === SCREENSHOT_ELEMENT_ID);
  if (shot && out.elements) out.elements = out.elements.map((e) => (e.id === SCREENSHOT_ELEMENT_ID ? { ...shot } : e));
  return out;
}

/**
 * Clears a scene's markup (card 9.9): zones, field places, key bindings, menu places, focus and every element but
 * the screenshot, so the scene keeps its picture (card 9.9, problem 2).
 *
 * @param scene - The scene.
 * @returns The scene with only its screenshot.
 */
export function clearLayout(scene: Scene): Scene {
  const { zones: _z, fields: _f, keys: _k, menus: _m, focus: _fo, elements, ...rest } = scene;
  const shot = (elements ?? []).filter((e) => e.id === SCREENSHOT_ELEMENT_ID);
  return { ...rest, ...(shot.length ? { elements: shot } : {}) };
}

/**
 * How much markup the scenes carry, the screenshot not counted (card 9.9).
 *
 * @param scenes - The scenes.
 * @returns The counts.
 */
export function layoutCount(scenes: readonly Scene[]): LayoutCount {
  const n: LayoutCount = { zones: 0, fields: 0, elements: 0, keys: 0 };
  for (const sc of scenes) {
    n.zones += sc.zones?.length ?? 0;
    n.fields += sc.fields?.length ?? 0;
    n.keys += sc.keys?.length ?? 0;
    n.elements += (sc.elements ?? []).filter((e) => e.id !== SCREENSHOT_ELEMENT_ID).length;
  }
  return n;
}

/**
 * Every id of the scenario that is unique over it: scenes, zones, key bindings, routes.
 *
 * @param s - The scenario.
 * @returns The ids.
 */
function takenIds(s: Scenario): Set<string> {
  const ids = new Set<string>();
  for (const v of s.variants) {
    for (const sc of v.scenes) {
      ids.add(sc.id);
      for (const z of sc.zones ?? []) ids.add(z.id);
      for (const k of sc.keys ?? []) ids.add(k.id);
    }
    for (const r of v.routes ?? []) ids.add(r.id);
  }
  return ids;
}

/**
 * Replaces references by the rename map: bare ids under reference properties and the id after `zone:` and the like.
 *
 * @param node - A part of a copy.
 * @param rename - Old id to new.
 * @param ref - Whether the part sits under a reference property.
 * @returns The part with references replaced.
 */
function renamed(node: unknown, rename: ReadonlyMap<string, string>, ref = false): unknown {
  if (typeof node === "string") {
    if (!ref) return node;
    const at = node.indexOf(":");
    const head = at >= 0 ? node.slice(0, at + 1) : "";
    const next = rename.get(at >= 0 ? node.slice(at + 1) : node);
    return next === undefined ? node : `${head}${next}`;
  }
  if (Array.isArray(node)) return node.map((x) => renamed(x, rename, ref));
  if (node && typeof node === "object") {
    return Object.fromEntries(Object.entries(node).map(([k, x]) => {
      // The rows of a context menu are keyed by their zones (decision 111): a copied zone takes its row along.
      if (k === "rows" && typeof (node as { menu?: unknown }).menu === "string" && x && typeof x === "object" && !Array.isArray(x)) {
        return [k, Object.fromEntries(Object.entries(x).map(([zone, own]) => [rename.get(zone) ?? zone, renamed(own, rename)]))];
      }
      return [k, renamed(x, rename, REFERENCES.has(k))];
    }));
  }
  return node;
}

/** Every `goto` target inside reactions. */
function gotoTargets(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) for (const x of node) gotoTargets(x, out);
  else if (node && typeof node === "object") {
    for (const [k, x] of Object.entries(node)) {
      if (k === "goto" && typeof x === "string") out.push(x);
      else gotoTargets(x, out);
    }
  }
  return out;
}

/**
 * The menu places of a copy with overrides for the items whose description goes to a copied scene (decision Э7-5):
 * the override is the description's reactions going to the copies.
 *
 * @param place - The copied place, references already renamed.
 * @param defs - The menu descriptions.
 * @param rename - Old id to new.
 * @returns The place.
 */
function withOverrides(place: MenuPlace, defs: Map<string, MenuDef>, rename: ReadonlyMap<string, string>): MenuPlace {
  const override: Record<string, Reactions> = { ...(place.override ?? {}) };
  let added = false;
  for (const id of placeMenus(defs, place)) {
    for (const item of defs.get(id)?.items ?? []) {
      if (item.submenu !== undefined || override[item.id] !== undefined) continue;
      if (!gotoTargets([item.branches, item.otherwise]).some((x) => rename.has(x))) continue;
      const reactions: Reactions = {};
      if (item.branches) reactions.branches = item.branches;
      if (item.otherwise) reactions.otherwise = item.otherwise;
      override[item.id] = renamed(reactions, rename) as Reactions;
      added = true;
    }
  }
  return added ? { ...place, override } : place;
}

/**
 * Copies of scenes for another device: new ids, references moved to the copies, markup per the layout mode, menu
 * overrides per decision Э7-5.
 *
 * @param s - The scenario.
 * @param from - The source device.
 * @param to - The receiving device.
 * @param scenes - The scenes to copy, in order.
 * @param layout - The markup mode.
 * @param rename - Filled with old id to new; may hold more ids already (routes).
 * @returns The copies.
 */
function copiesOf(s: Scenario, from: Variant, to: Variant, scenes: readonly Scene[], layout: LayoutMode, rename: Map<string, string>): Scene[] {
  const taken = takenIds(s);
  for (const id of rename.values()) taken.add(id);
  const issue = (id: string) => {
    const next = suffixedId(id, taken);
    taken.add(next);
    rename.set(id, next);
  };
  for (const sc of scenes) {
    issue(sc.id);
    for (const z of sc.zones ?? []) issue(z.id);
    for (const k of sc.keys ?? []) issue(k.id);
  }
  const a = stageSize(from);
  const b = stageSize(to);
  const defs = menuDefs(s.menus);
  return scenes.map((sc) => {
    let copy = renamed(structuredClone(sc), rename) as Scene;
    copy.id = rename.get(sc.id)!;
    if (copy.menus) copy.menus = copy.menus.map((p) => withOverrides(p, defs, rename));
    if (layout === "recalc" && (a.w !== b.w || a.h !== b.h)) copy = scaleScene(copy, b.w / a.w, b.h / a.h, s.media);
    if (layout === "clear") copy = clearLayout(copy);
    return copy;
  });
}

/**
 * A route copied for another device: a new id, milestones and traps on scenes left out dropped with the order arrows
 * touching them, references moved to the copies.
 *
 * @param r - The route.
 * @param rename - Old id to new, scenes included.
 * @returns The copy.
 */
function routeCopy(r: Route, rename: ReadonlyMap<string, string>): Route {
  const kept = r.milestones.filter((m) => m.scene === undefined || rename.has(m.scene));
  const ids = new Set(kept.map((m) => m.id));
  const end = (x: string) => {
    const at = x.indexOf(":");
    return at >= 0 ? rename.has(x.slice(at + 1)) : ids.has(x);
  };
  const out: Route = { ...r, milestones: kept };
  if (r.links) out.links = r.links.filter((l) => end(l.from) && end(l.to));
  if (r.traps) out.traps = r.traps.filter((t) => rename.has(t.scene));
  return { ...(renamed(out, rename) as Route), id: rename.get(r.id)! };
}

/**
 * Sorts scenes by the order of their stages, keeping the order within a stage.
 *
 * @param s - The scenario.
 * @param scenes - The scenes.
 * @returns The sorted scenes.
 */
function byStage(s: Scenario, scenes: Scene[]): Scene[] {
  const order = new Map((s.stages ?? []).map((st, i) => [st.id, i]));
  const rank = (sc: Scene) => (sc.stage === undefined ? -1 : order.get(sc.stage) ?? -1);
  return scenes.map((sc, i) => ({ sc, i })).sort((x, y) => rank(x.sc) - rank(y.sc) || x.i - y.i).map(({ sc }) => sc);
}

/**
 * A device without the given scenes: its routes lose milestones, traps and arrows on them (card 9.5, «Заменить»).
 *
 * @param v - The device.
 * @param gone - The scene ids taken away.
 * @returns The device.
 */
function withoutScenes(v: Variant, gone: ReadonlySet<string>): Variant {
  if (!gone.size) return v;
  const scenes = v.scenes.filter((x) => !gone.has(x.id));
  const routes = v.routes?.map((r) => {
    const milestones = r.milestones.filter((m) => m.scene === undefined || !gone.has(m.scene));
    const ids = new Set(milestones.map((m) => m.id));
    const end = (x: string) => {
      const at = x.indexOf(":");
      return at >= 0 ? !gone.has(x.slice(at + 1)) : ids.has(x);
    };
    const out: Route = { ...r, milestones };
    if (r.links) out.links = r.links.filter((l) => end(l.from) && end(l.to));
    if (r.traps) out.traps = r.traps.filter((t) => !gone.has(t.scene));
    return out;
  });
  return { ...v, scenes, ...(routes ? { routes } : {}) };
}

/**
 * «Скопировать из устройства» (cards 9.5, 9.6): copies of the source's scenes of the chosen stages, and of its
 * routes, go to the receiver. A receiver without scenes takes the first copy as its start. One call is one edit.
 *
 * @param s - The scenario.
 * @param plan - What to copy and how.
 * @returns The new scenario and the copies' ids, or `null` when nothing is copied.
 */
export function copyFromDevice(s: Scenario, plan: DeviceCopy): Copied | null {
  const from = s.variants.find((v) => v.id === plan.from);
  const to0 = s.variants.find((v) => v.id === plan.to);
  if (!from || !to0 || from.id === to0.id) return null;
  const chosen = new Set<StageKey>(plan.stages);
  const picked = from.scenes.filter((sc) => chosen.has(sc.stage ?? null));
  if (!picked.length) return null;
  const gone = plan.replace ? new Set(to0.scenes.filter((sc) => chosen.has(sc.stage ?? null)).map((sc) => sc.id)) : new Set<string>();
  const to = withoutScenes(to0, gone);
  const base: Scenario = { ...s, variants: s.variants.map((v) => (v.id === to.id ? to : v)) };
  const rename = new Map<string, string>();
  const routes = plan.routes ? (from.routes ?? []) : [];
  const taken = takenIds(base);
  for (const r of routes) {
    const id = suffixedId(r.id, taken);
    taken.add(id);
    rename.set(r.id, id);
  }
  const copies = copiesOf(base, from, to, picked, plan.layout, rename);
  const scenes = byStage(base, [...to.scenes, ...copies]);
  const start = scenes.some((x) => x.id === to.start) ? to.start : scenes[0].id;
  const next: Variant = { ...to, scenes, start };
  if (routes.length) next.routes = [...(to.routes ?? []), ...routes.map((r) => routeCopy(r, rename))];
  const order = new Map(scenes.map((x, i) => [x.id, i]));
  const created = copies.map((x) => x.id).sort((x, y) => order.get(x)! - order.get(y)!);
  return { scenario: { ...base, variants: base.variants.map((v) => (v.id === next.id ? next : v)) }, scenes: created };
}

/**
 * Copies scenes of a device into another one or into itself (cards 3.4, 9.7, 9.8): «Создать такую же сцену у …», a
 * paste of copied scenes. Each copy keeps the stage of its original and goes to the end of that stage, or in front of
 * `before`. A receiver without scenes takes the first copy as its start.
 *
 * @param s - The scenario.
 * @param from - The source device.
 * @param scenes - The scene ids, in order.
 * @param to - The receiving device.
 * @param layout - The markup mode.
 * @param before - The receiver's scene the copies go in front of.
 * @returns The new scenario and the copies' ids, or `null`.
 */
export function copyScenesTo(s: Scenario, from: string, scenes: readonly string[], to: string, layout: LayoutMode, before?: string): Copied | null {
  const src = s.variants.find((v) => v.id === from);
  const dst = s.variants.find((v) => v.id === to);
  if (!src || !dst) return null;
  const picked = scenes.map((id) => src.scenes.find((x) => x.id === id)).filter((x): x is Scene => !!x);
  if (!picked.length) return null;
  const copies = copiesOf(s, src, dst, picked, src.id === dst.id ? "keep" : layout, new Map());
  let list: Scene[];
  const at = before === undefined ? -1 : dst.scenes.findIndex((x) => x.id === before);
  if (at >= 0) {
    const stage = dst.scenes[at].stage;
    list = dst.scenes.slice();
    list.splice(at, 0, ...copies.map(({ stage: _old, ...c }): Scene => (stage === undefined ? c : { ...c, stage })));
  } else list = byStage(s, [...dst.scenes, ...copies]);
  const start = list.some((x) => x.id === dst.start) ? dst.start : list[0].id;
  const next: Variant = { ...dst, scenes: list, start };
  return { scenario: { ...s, variants: s.variants.map((v) => (v.id === to ? next : v)) }, scenes: copies.map((c) => c.id) };
}

/**
 * The presets of the device list (card 9.2), with whether each is already used.
 *
 * @param s - The scenario.
 * @returns The presets in list order.
 */
export function presetChoices(s: Scenario): { key: string; title: string; screen: { w: number; h: number }; used: boolean }[] {
  const used = usedPresets(s);
  return DESKTOP_PRESETS.map((p) => ({ key: p.key, title: p.title, screen: p.screen, used: used.has(p.key) }));
}

/**
 * Removes a device with its scenes and routes. The last device stays: a scenario has at least one.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @returns The new scenario, or `null`.
 */
export function deleteDevice(s: Scenario, device: string): Scenario | null {
  if (s.variants.length < 2 || !s.variants.some((v) => v.id === device)) return null;
  return { ...s, variants: s.variants.filter((v) => v.id !== device) };
}

/**
 * The screenshot of a scene when its size is not the device's (decision 114, card 9.6): its size and the device whose
 * screen it fits, the one it was most likely copied from.
 *
 * @param s - The scenario.
 * @param v - The device of the scene.
 * @param scene - The scene.
 * @returns The mismatch, or `null` when the screenshot fits or the scene has none.
 */
export function shotMismatch(s: Scenario, v: Variant, scene: Scene): { w: number; h: number; need: { w: number; h: number }; from?: string } | null {
  const shot = scene.elements?.find((e) => e.id === SCREENSHOT_ELEMENT_ID);
  if (!shot || shot.w !== undefined || shot.h !== undefined) return null;
  const m = s.media.find((x) => x.id === shot.media);
  const need = stageSize(v);
  if (!m || (m.w === need.w && m.h === need.h)) return null;
  const from = s.variants.find((x) => x.id !== v.id && stageSize(x).w === m.w && stageSize(x).h === m.h)?.title;
  return { w: m.w, h: m.h, need, ...(from ? { from } : {}) };
}
