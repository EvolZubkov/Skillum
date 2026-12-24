/**
 * @module shared/sim/menus
 *
 * Menus of a scene: what a menu place offers and where its items are
 * (`docs/specs/sim-scenario/exchange-format.md`, sections 3.7 and 5.5; `v2-design.md`, subsection
 * 1.1; decisions 58 and 60; PLAN_sim_e6_model.md, Э6-6 and Э6-7).
 *
 * A menu is described once (`menus` of the scenario) and placed on a scene (`scene.menus`). A place
 * is one of three:
 * - a menu BAR (`kind: bar`): `items` are the frames of the bar items on the screenshot, always
 *   there; an item with a submenu opens its level;
 * - a CONTEXT menu (`kind: context`): opened on the objects `on`; its root level is the entry of
 *   `levels` whose `item` is the menu's own id;
 * - a DROP menu with `items` and no level of its own — a «scene-double»: the screenshot already shows
 *   the open menu, the place is open while the scene is shown, closing it runs `close`.
 *
 * Levels (`levels[]`) are keyed by the item that opens them and carry the picture of the open level
 * and the frames of its items. Frames are in absolute stage pixels at the position the author laid
 * the level out; a context menu is shifted to the point where it opens, and its submenus with it.
 * Since levels and `override` are keyed by item ids, item ids are unique within the menus opened
 * from one place (a check of `./validate`).
 *
 * A context menu on a scrolling element acts on every row of it (decision 111): a right click on a
 * zone inside the element (`in`) opens the element's place «at the row», and `rows[<zone>]`
 * overrides the reactions of the items there; the other rows and items behave by the place.
 *
 * Pure and framework-free: the engine, the optimum search, the hints and the checks share it.
 */
import type { MenuDef, MenuItem, MenuItemPlace, MenuPlace, Reactions, Scene } from "./contract";

/** A level of a place: the picture of an open menu and its item frames. */
export type PlaceLevel = NonNullable<MenuPlace["levels"]>[number];

/** The menus of a scenario by id. */
export function menuDefs(menus: MenuDef[] | undefined): Map<string, MenuDef> {
  return new Map((menus ?? []).map((m) => [m.id, m]));
}

/** An item of a menu. */
export function itemOf(defs: Map<string, MenuDef>, menu: string, item: string): MenuItem | undefined {
  return defs.get(menu)?.items.find((i) => i.id === item);
}

/** The level an item opens on a place, if the author laid one out. */
export function levelOf(place: MenuPlace, item: string): PlaceLevel | undefined {
  return (place.levels ?? []).find((l) => l.item === item);
}

/** Is the place a scene-double of an open drop menu: frames of its items and nothing to open it? */
export function isDouble(def: MenuDef | undefined, place: MenuPlace): boolean {
  return def?.kind === "drop" && (place.items?.length ?? 0) > 0;
}

/**
 * Every menu opened from a place: its own menu and the submenus below it, each once.
 *
 * @param defs The menus of the scenario.
 * @param place The place.
 * @returns Menu ids in the order they are reached; a missing description is left out.
 */
export function placeMenus(defs: Map<string, MenuDef>, place: MenuPlace): string[] {
  const out: string[] = [];
  const walk = (id: string) => {
    if (out.includes(id) || !defs.has(id)) return;
    out.push(id);
    for (const i of defs.get(id)!.items) if (i.submenu !== undefined) walk(i.submenu);
  };
  walk(place.menu);
  return out;
}

/**
 * The reactions of an item on a place: at a row, the row's own (`rows`); else the place's `override`; else the
 * description's own.
 *
 * @param place The place.
 * @param item The item.
 * @param row The zone of the row the menu opened at, if any.
 */
export function itemReactions(place: MenuPlace, item: MenuItem, row?: string): Reactions {
  return (row !== undefined ? place.rows?.[row]?.[item.id] : undefined) ?? place.override?.[item.id] ?? item;
}

/**
 * Every set of reactions an item can run on a place: by the place, and at each row with its own. For the checks, the
 * map and the route, which see every way the item may go.
 *
 * @param place The place.
 * @param item The item.
 * @returns The place's set first, then the rows' in their order.
 */
export function itemReactionSets(place: MenuPlace, item: MenuItem): { row?: string; reactions: Reactions }[] {
  const out: { row?: string; reactions: Reactions }[] = [{ reactions: itemReactions(place, item) }];
  for (const [row, own] of Object.entries(place.rows ?? {})) if (own[item.id]) out.push({ row, reactions: own[item.id] });
  return out;
}

/**
 * The row a context place opens at for an object: a zone inside a scrolling element the place stands on.
 *
 * @param scene The scene.
 * @param place The place.
 * @param zone The zone id.
 * @returns `true` when the zone is a row of an element in `on`.
 */
export function isRowOf(scene: Scene, place: MenuPlace, zone: string): boolean {
  const z = (scene.zones ?? []).find((x) => x.id === zone);
  return z?.in !== undefined && (place.on ?? []).includes(`element:${z.in}`);
}

/** The bar of a scene, if it has one. */
export function barPlace(scene: Scene, defs: Map<string, MenuDef>): MenuPlace | undefined {
  return (scene.menus ?? []).find((p) => defs.get(p.menu)?.kind === "bar");
}

/** The scene-double drop place of a scene, if it is one. */
export function doublePlace(scene: Scene, defs: Map<string, MenuDef>): MenuPlace | undefined {
  return (scene.menus ?? []).find((p) => isDouble(defs.get(p.menu), p));
}

/**
 * The context place that opens on an object.
 *
 * @param scene The scene.
 * @param defs The menus of the scenario.
 * @param target `zone:<id>`, `field:<field>`, `element:<id>` or `scene`.
 */
export function contextPlace(scene: Scene, defs: Map<string, MenuDef>, target: string): MenuPlace | undefined {
  return (scene.menus ?? []).find((p) => defs.get(p.menu)?.kind === "context" && (p.on ?? []).includes(target));
}

/** Can a menu with this id be reached on a scene: placed there, or a submenu of a placed one? */
export function menuOnScene(scene: Scene, defs: Map<string, MenuDef>, menu: string): boolean {
  return (scene.menus ?? []).some((p) => placeMenus(defs, p).includes(menu));
}

/** A frame shifted by an offset. */
export function shifted(f: MenuItemPlace, dx: number, dy: number): MenuItemPlace {
  return dx === 0 && dy === 0 ? f : { ...f, x: f.x + dx, y: f.y + dy };
}

/**
 * Where a context level opens: its top left corner at the point, as in Windows; what does not fit
 * the stage opens to the other side on that axis, and what does not fit either way is moved inside.
 *
 * @param point The point of the right click, or the bottom left corner of the object for the keyboard.
 * @param size The picture of the level.
 * @param stage The stage.
 * @returns The top left corner of the level.
 */
export function placeAt(point: { x: number; y: number }, size: { w: number; h: number }, stage: { w: number; h: number }): { x: number; y: number } {
  const axis = (p: number, len: number, room: number) => {
    if (p + len <= room) return p;
    if (p - len >= 0) return p - len;
    return Math.max(0, room - len);
  };
  return { x: axis(Math.round(point.x), size.w, stage.w), y: axis(Math.round(point.y), size.h, stage.h) };
}
