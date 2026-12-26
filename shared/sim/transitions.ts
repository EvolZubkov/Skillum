/**
 * @module shared/sim/transitions
 * @description The transitions of a device as the reactions make them (decision 126, addendum 2026-12-14; cards 6.16,
 * 10.31–10.37): every reaction «Перейти на сцену», «Завершить прогон» and «Провал» with the event it hangs on, its
 * branch or «Иначе», the condition of the branch and the delay. The canvas of a scene draws its entries and exits from
 * them, the «Переходы» view of the map draws the pairs of scenes, the properties list them.
 *
 * Nothing here is stored: the format does not change. The rules are those of the validator, so the map and the checks
 * agree: a reaction after «Завершить прогон» or «Провал» in the same list never runs and makes no transition, a
 * «Перейти» to a scene the device does not have makes none either.
 *
 * Pure and framework-free.
 */
import type { Effect, MenuDef, ReactionWhen, Reactions, Scenario, Scene, Variant } from "./contract";
import { itemReactions, menuDefs, placeMenus } from "./menus";
import { SceneGraph, sceneFlow, type SceneFlow } from "./scene-graph";

/** The event a transition hangs on. */
export type TransitionSource =
  /** Entering the scene. */
  | { kind: "enter" }
  | { kind: "zone"; zone: string; title: string }
  | { kind: "key"; key: string; title: string }
  /** Committing a field: typing, picking, checking. */
  | { kind: "field"; field: string; title: string }
  /**
   * A menu item; the title is the path «Файл › Создать входящий». `place` — the menu placed on the scene the item is
   * reached through; `override` — the reactions are those of the scene (`place.override`), not of the description;
   * `row` — those of one row of the scrolling element the context menu stands on (`place.rows`, decision 111).
   */
  | { kind: "menu"; menu: string; item: string; title: string; place: string; override: boolean; row?: string }
  /** Closing the open menu of a scene-double. */
  | { kind: "close"; menu: string; title: string };

/** Where a transition leads. */
export type TransitionTarget =
  | { scene: string }
  | { finish: true }
  | { fail: string };

/** One reaction that leaves the scene or ends the run. */
export interface Transition {
  /** The scene of the reaction. */
  from: string;
  source: TransitionSource;
  /** The branch, counted from 0; `"otherwise"` — «Иначе». */
  branch: number | "otherwise";
  /** The condition of the branch, when it has one. */
  when?: ReactionWhen;
  /** The delay of the reaction, ms; absent or 0 — none. */
  delayMs?: number;
  to: TransitionTarget;
  /** The place of the reaction in its list: the edit of a link (step 2) addresses it. */
  effect: number;
}

/**
 * Does a transition stand under a condition, in «Иначе» or after a delay? The map and the canvas draw it dashed.
 *
 * @param t - The transition.
 * @returns Whether it is not certain.
 */
export function isConditional(t: Transition): boolean {
  return t.when !== undefined || t.branch === "otherwise" || (t.delayMs ?? 0) > 0;
}

/**
 * The paths of the menus of a place: «Файл» for the drop menu a bar item opens, so its item reads «Файл › Создать
 * входящий». A submenu carries the path through the item that opens it; a bar has no title of its own on the screen.
 *
 * @param defs - The menus of the scenario.
 * @param menu - The menu of the place.
 * @returns The path of each menu.
 */
function menuPaths(defs: Map<string, MenuDef>, menu: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (id: string, path: string) => {
    if (out.has(id) || !defs.has(id)) return;
    out.set(id, path);
    for (const i of defs.get(id)!.items) if (i.submenu !== undefined) walk(i.submenu, path ? `${path} › ${i.title}` : i.title);
  };
  const def = defs.get(menu);
  // A menu bar has no title on the screen: the path starts with its item, «Файл › Создать входящий».
  walk(menu, def?.kind === "bar" ? "" : def?.title ?? menu);
  return out;
}

/**
 * The transitions of one list of reactions.
 *
 * @param from - The scene.
 * @param source - The event.
 * @param branch - The branch or «Иначе».
 * @param when - The condition of the branch.
 * @param effects - The reactions.
 * @param scenes - The scenes of the device.
 * @param out - Where the transitions go.
 */
function fromList(
  from: string, source: TransitionSource, branch: number | "otherwise", when: ReactionWhen | undefined,
  effects: Effect[], scenes: Set<string>, out: Transition[],
): void {
  for (let i = 0; i < effects.length; i += 1) {
    const e = effects[i];
    const base = { from, source, branch, ...(when !== undefined ? { when } : {}), ...(e.delayMs ? { delayMs: e.delayMs } : {}), effect: i };
    if ("goto" in e) {
      if (scenes.has(e.goto)) out.push({ ...base, to: { scene: e.goto } });
    } else if ("finish" in e) {
      out.push({ ...base, to: { finish: true } });
      return;
    } else if ("fail" in e) {
      out.push({ ...base, to: { fail: e.fail.error?.trim() ?? "" } });
      return;
    }
  }
}

/**
 * The transitions of the reactions of one event.
 *
 * @param from - The scene.
 * @param source - The event.
 * @param r - Its reactions.
 * @param scenes - The scenes of the device.
 * @param out - Where the transitions go.
 */
function fromReactions(from: string, source: TransitionSource, r: Reactions | undefined, scenes: Set<string>, out: Transition[]): void {
  if (!r) return;
  (r.branches ?? []).forEach((b, i) => fromList(from, source, i, b.when, b.effects, scenes, out));
  if (r.otherwise) fromList(from, source, "otherwise", undefined, r.otherwise, scenes, out);
}

/**
 * The transitions of a scene in the order of the scene: entering it, zones, key bindings, fields, menu items, closing
 * the menu.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param scenes - The scene ids of its device.
 * @returns The transitions.
 */
export function sceneTransitions(s: Scenario, scene: Scene, scenes: Set<string>): Transition[] {
  const out: Transition[] = [];
  const id = scene.id;
  fromReactions(id, { kind: "enter" }, scene.onEnter, scenes, out);
  for (const z of scene.zones ?? []) fromReactions(id, { kind: "zone", zone: z.id, title: z.title ?? z.id }, z, scenes, out);
  for (const k of scene.keys ?? []) fromReactions(id, { kind: "key", key: k.id, title: k.keys }, k, scenes, out);
  const fields = new Map((s.fields ?? []).map((f) => [f.id, f]));
  for (const p of scene.fields ?? []) {
    fromReactions(id, { kind: "field", field: p.field, title: fields.get(p.field)?.title ?? p.field }, p.onCommit, scenes, out);
  }
  const defs = menuDefs(s.menus);
  for (const place of scene.menus ?? []) {
    const paths = menuPaths(defs, place.menu);
    for (const menu of placeMenus(defs, place)) {
      for (const item of defs.get(menu)!.items) {
        if (item.submenu !== undefined) continue;
        const path = paths.get(menu) ?? menu;
        const title = path ? `${path} › ${item.title}` : item.title;
        const override = place.override?.[item.id] !== undefined;
        fromReactions(id, { kind: "menu", menu, item: item.id, title, place: place.menu, override }, itemReactions(place, item), scenes, out);
        for (const [row, own] of Object.entries(place.rows ?? {})) {
          if (!own[item.id]) continue;
          const z = (scene.zones ?? []).find((x) => x.id === row);
          fromReactions(id, { kind: "menu", menu, item: item.id, title: `${title} · строка «${z?.title ?? row}»`, place: place.menu, override: true, row }, own[item.id], scenes, out);
        }
      }
    }
    if (place.close) fromReactions(id, { kind: "close", menu: place.menu, title: `Закрытие меню «${defs.get(place.menu)?.title ?? place.menu}»` }, place.close, scenes, out);
  }
  return out;
}

/** The transitions of a device and what follows from them. */
export interface DeviceTransitions {
  /** Every transition, scene by scene. */
  all: Transition[];
  /** The graph of the scenes, as the checks build it. */
  graph: SceneGraph;
  /** Unreachable scenes and dead ends (card 10.37). */
  flow: SceneFlow;
}

/**
 * The transitions of a device.
 *
 * @param s - The scenario.
 * @param v - The device.
 * @returns The transitions, the graph and the flow.
 */
export function deviceTransitions(s: Scenario, v: Variant): DeviceTransitions {
  const ids = new Set(v.scenes.map((sc) => sc.id));
  const all = v.scenes.flatMap((sc) => sceneTransitions(s, sc, ids));
  const graph = new SceneGraph();
  for (const t of all) {
    if ("scene" in t.to) graph.edge(t.from, t.to.scene, t.when !== undefined || t.branch === "otherwise");
    else if ("finish" in t.to) graph.finish(t.from);
    else graph.fail(t.from);
  }
  return { all, graph, flow: sceneFlow(graph, v.scenes.map((sc) => sc.id), v.start) };
}

/** One target of the exits of a scene: a plaque of the canvas (card 6.16). */
export interface SceneExit {
  to: TransitionTarget;
  /** The transitions to it, in the order of the scene. */
  via: Transition[];
}

/** One scene the entries of a scene come from: a plaque left of the canvas. */
export interface SceneEntry {
  from: string;
  via: Transition[];
}

/**
 * The key of a target, so several events to one target make one plaque.
 *
 * @param to - The target.
 * @returns The key.
 */
export function targetKey(to: TransitionTarget): string {
  return "scene" in to ? `scene:${to.scene}` : "finish" in to ? "finish" : `fail:${to.fail}`;
}

/**
 * The exits of a scene: one per target, in the order of the first reaction to it. A transition to the scene itself is
 * an exit too (card 6.16).
 *
 * @param all - The transitions of the device.
 * @param scene - The scene.
 * @returns The exits.
 */
export function sceneExits(all: Transition[], scene: string): SceneExit[] {
  const out = new Map<string, SceneExit>();
  for (const t of all) {
    if (t.from !== scene) continue;
    const k = targetKey(t.to);
    const e = out.get(k) ?? { to: t.to, via: [] };
    e.via.push(t);
    out.set(k, e);
  }
  return [...out.values()];
}

/**
 * The entries of a scene: one per scene whose reactions lead here, in the order of the scenes of the device. A
 * transition to itself is not an entry.
 *
 * @param all - The transitions of the device.
 * @param scene - The scene.
 * @param order - The scene ids of the device in their order.
 * @returns The entries.
 */
export function sceneEntries(all: Transition[], scene: string, order: string[]): SceneEntry[] {
  const out = new Map<string, SceneEntry>();
  for (const t of all) {
    if (!("scene" in t.to) || t.to.scene !== scene || t.from === scene) continue;
    const e = out.get(t.from) ?? { from: t.from, via: [] };
    e.via.push(t);
    out.set(t.from, e);
  }
  return order.filter((id) => out.has(id)).map((id) => out.get(id)!);
}

/** A pair of scenes joined by transitions: one line of the «Переходы» view (card 10.31). */
export interface ScenePair {
  /** The scenes in the order of the device. */
  a: string;
  b: string;
  /** Transitions a → b and b → a. */
  ab: Transition[];
  ba: Transition[];
}

/**
 * The pairs of scenes joined by «Перейти на сцену», one per pair, in the order of the first transition. A transition to
 * the scene itself makes no pair.
 *
 * @param all - The transitions (filtered or not).
 * @param order - The scene ids of the device in their order.
 * @returns The pairs.
 */
export function scenePairs(all: Transition[], order: string[]): ScenePair[] {
  const index = new Map(order.map((id, i) => [id, i]));
  const out = new Map<string, ScenePair>();
  for (const t of all) {
    if (!("scene" in t.to) || t.to.scene === t.from) continue;
    const [a, b] = (index.get(t.from) ?? 0) <= (index.get(t.to.scene) ?? 0) ? [t.from, t.to.scene] : [t.to.scene, t.from];
    const k = `${a}\u0000${b}`;
    const p = out.get(k) ?? { a, b, ab: [], ba: [] };
    (t.from === a ? p.ab : p.ba).push(t);
    out.set(k, p);
  }
  return [...out.values()];
}

/**
 * A stable key of the event of a transition, for a selected link: `enter`, `zone:<id>`, `key:<id>`, `field:<id>`,
 * `menu:<menu>/<item>`, `close:<menu>`.
 *
 * @param src - The event.
 * @returns The key.
 */
export function sourceKey(src: TransitionSource): string {
  switch (src.kind) {
    case "enter": return "enter";
    case "zone": return `zone:${src.zone}`;
    case "key": return `key:${src.key}`;
    case "field": return `field:${src.field}`;
    case "menu": return `menu:${src.menu}/${src.item}`;
    default: return `close:${src.menu}`;
  }
}

/**
 * The transition of a selected link: the event, the branch and the place of the reaction in its list.
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param scene - The scene.
 * @param source - The key of the event ({@link sourceKey}).
 * @param branch - The branch or «Иначе».
 * @param effect - The place of the reaction.
 * @returns The transition, or `undefined` when the reactions no longer make it.
 */
export function findTransition(
  s: Scenario, v: Variant, scene: string, source: string, branch: number | "otherwise", effect: number,
): Transition | undefined {
  const sc = v.scenes.find((x) => x.id === scene);
  if (!sc) return undefined;
  return sceneTransitions(s, sc, new Set(v.scenes.map((x) => x.id)))
    .find((t) => sourceKey(t.source) === source && t.branch === branch && t.effect === effect);
}
