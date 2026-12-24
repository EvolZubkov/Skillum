/**
 * @module features/sim-editor/document/menus
 * @description The edit commands of menus (plan Э7, task 5; decisions 58, 60; cards 7.3 – 7.9, 7.12). A menu is
 * DESCRIBED once for the scenario (`menus[]`: kind, items with titles, access keys, submenus and reactions, `wrap`,
 * the look of the highlight) and PLACED on a scene (`scene.menus[]`): the frames of the items of a menu bar on the
 * screenshot, every expanded level — the picture of a `drop` menu opened by an item, with the frames of its items — and,
 * for a context menu, the objects it opens on, its picture as the root level, overrides of an item's reactions.
 *
 * A scene holds one place per menu. Frames are kept in the order of the items of the description, so «Расставить
 * рамки» and the checks read them the same way. Removing an item or a description takes every frame, level and
 * override that names it along, in the same edit: the checks then report only what the author has to decide.
 */
import type { MenuDef, MenuItem, MenuItemPlace, MenuPlace, Reactions, Scenario, Scene, Zone } from "@shared/sim/contract";
import { maxSerial } from "./ids";
import { withSceneOf } from "./objects";
import { withRowReactions } from "./reactions";
import { numberedTitle } from "./stages";

/** A frame of an item without its item id. */
export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The kinds of menus with their titles in «Вид меню» (card 7.7). */
export const MENU_KIND_TITLE: Record<MenuDef["kind"], string> = { bar: "Строка меню", drop: "Выпадающее", context: "Контекстное" };

/** The title a new description of a kind gets. */
const NEW_MENU_TITLE: Record<MenuDef["kind"], string> = { bar: "Строка меню", drop: "Выпадающее меню", context: "Контекстное меню" };

/** The prefix of the ids of new descriptions and of new items. */
const MENU_PREFIX = "menu-";
const ITEM_PREFIX = "item-";

/**
 * A description of the scenario.
 *
 * @param s - The scenario.
 * @param menu - The description id.
 * @returns The description, if any.
 */
export const menuOf = (s: Scenario, menu: string): MenuDef | undefined => s.menus?.find((m) => m.id === menu);

/**
 * Replaces a description.
 *
 * @param s - The scenario.
 * @param menu - The description id.
 * @param fn - The new description; `null` — the command does not apply.
 * @returns The new scenario or `null`.
 */
function withMenu(s: Scenario, menu: string, fn: (m: MenuDef) => MenuDef | null): Scenario | null {
  const i = s.menus?.findIndex((m) => m.id === menu) ?? -1;
  if (i < 0) return null;
  const next = fn(s.menus![i]);
  if (!next) return null;
  const menus = s.menus!.slice();
  menus[i] = next;
  return { ...s, menus };
}

/**
 * Applies a change to every scene of every device.
 *
 * @param s - The scenario.
 * @param fn - The new scene, or the same one.
 * @returns The new scenario.
 */
function everyScene(s: Scenario, fn: (sc: Scene) => Scene): Scenario {
  return { ...s, variants: s.variants.map((v) => ({ ...v, scenes: v.scenes.map(fn) })) };
}

/**
 * Adds a description of a kind with no items.
 *
 * @param s - The scenario.
 * @param kind - The kind.
 * @returns The new scenario and the id.
 */
export function addMenuDef(s: Scenario, kind: MenuDef["kind"]): { scenario: Scenario; id: string } {
  const menus = s.menus ?? [];
  const id = `${MENU_PREFIX}${maxSerial(menus.map((m) => m.id), MENU_PREFIX) + 1}`;
  const title = numberedTitle(NEW_MENU_TITLE[kind], new Set(menus.map((m) => m.title ?? m.id)));
  return { scenario: { ...s, menus: [...menus, { id, title, kind, items: [] }] }, id };
}

/** What the inspector of a description changes; `undefined` keeps a property. */
export interface MenuDefPatch {
  title?: string;
  kind?: MenuDef["kind"];
  /** «С последнего пункта на первый». */
  wrap?: boolean;
  look?: MenuDef["look"] | null;
}

/**
 * Changes a description. An empty title is refused; `wrap: false` and an empty look are not written.
 *
 * @param s - The scenario.
 * @param menu - The description id.
 * @param patch - The properties.
 * @returns The new scenario or `null`.
 */
export function setMenuDef(s: Scenario, menu: string, patch: MenuDefPatch): Scenario | null {
  if (patch.title !== undefined && !patch.title.trim()) return null;
  return withMenu(s, menu, (m) => {
    const next: MenuDef = { ...m };
    if (patch.title !== undefined) next.title = patch.title.trim();
    if (patch.kind !== undefined) next.kind = patch.kind;
    if (patch.wrap !== undefined) {
      if (patch.wrap) next.wrap = true;
      else delete next.wrap;
    }
    if (patch.look !== undefined) {
      if (patch.look && ((patch.look.recolor?.length ?? 0) > 0 || patch.look.tolerance !== undefined)) next.look = patch.look;
      else delete next.look;
    }
    return JSON.stringify(next) === JSON.stringify(m) ? null : next;
  });
}

/**
 * Removes a description: its places on every scene, the levels it opens and the submenus naming it go too.
 *
 * @param s - The scenario.
 * @param menu - The description id.
 * @returns The new scenario or `null`.
 */
export function removeMenuDef(s: Scenario, menu: string): Scenario | null {
  const m = menuOf(s, menu);
  if (!m) return null;
  const opening = new Set((s.menus ?? []).flatMap((d) => d.items.filter((it) => it.submenu === menu).map((it) => it.id)));
  const gone = new Set(m.items.map((it) => it.id));
  const menus = (s.menus ?? []).filter((d) => d.id !== menu).map((d) => ({
    ...d,
    items: d.items.map((it) => {
      if (it.submenu !== menu) return it;
      const { submenu: _drop, ...rest } = it;
      return rest;
    }),
  }));
  const out = everyScene({ ...s, menus }, (sc) => {
    if (!sc.menus) return sc;
    const places = sc.menus.filter((p) => p.menu !== menu).map((p) => dropItems(p, gone, opening));
    return withPlaces(sc, places);
  });
  if (!out.menus!.length) delete out.menus;
  return out;
}

/**
 * Takes frames, levels and overrides of items out of a place.
 *
 * @param p - The place.
 * @param items - The items whose frames and overrides go.
 * @param levels - The items whose levels go.
 * @returns The place.
 */
function dropItems(p: MenuPlace, items: ReadonlySet<string>, levels: ReadonlySet<string>): MenuPlace {
  const next: MenuPlace = { ...p };
  if (p.items) next.items = p.items.filter((f) => !items.has(f.item));
  if (p.levels) {
    next.levels = p.levels.filter((l) => !levels.has(l.item) && !items.has(l.item)).map((l) => ({ ...l, items: l.items.filter((f) => !items.has(f.item)) }));
    if (!next.levels.length) delete next.levels;
  }
  if (p.override) {
    const o = Object.fromEntries(Object.entries(p.override).filter(([k]) => !items.has(k)));
    if (Object.keys(o).length) next.override = o;
    else delete next.override;
  }
  if (p.rows) {
    const rows = Object.fromEntries(Object.entries(p.rows)
      .map(([row, own]) => [row, Object.fromEntries(Object.entries(own).filter(([k]) => !items.has(k)))] as const)
      .filter(([, own]) => Object.keys(own).length));
    if (Object.keys(rows).length) next.rows = rows;
    else delete next.rows;
  }
  return next;
}

/** Writes the places of a scene; none — the key is not written. */
function withPlaces(sc: Scene, places: MenuPlace[]): Scene {
  const out = { ...sc };
  if (places.length) out.menus = places;
  else delete out.menus;
  return out;
}

/**
 * Adds an item to the end of a description: «Пункт N».
 *
 * @param s - The scenario.
 * @param menu - The description id.
 * @returns The new scenario and the item id, or `null`.
 */
export function addMenuItem(s: Scenario, menu: string): { scenario: Scenario; id: string } | null {
  const ids = (s.menus ?? []).flatMap((m) => m.items.map((it) => it.id));
  const id = `${ITEM_PREFIX}${maxSerial(ids, ITEM_PREFIX) + 1}`;
  const scenario = withMenu(s, menu, (m) => {
    const title = numberedTitle("Пункт", new Set(m.items.map((it) => it.title)));
    return { ...m, items: [...m.items, { id, title }] };
  });
  return scenario && { scenario, id };
}

/** What the card of an item changes; an empty key or submenu removes it. */
export interface MenuItemPatch {
  title?: string;
  key?: string;
  submenu?: string;
}

/**
 * Changes an item. An empty title, a key longer than one character, a submenu that is not a `drop` description or the
 * description itself are refused.
 *
 * @param s - The scenario.
 * @param menu - The description id.
 * @param item - The item id.
 * @param patch - The properties.
 * @returns The new scenario or `null`.
 */
export function setMenuItem(s: Scenario, menu: string, item: string, patch: MenuItemPatch): Scenario | null {
  if (patch.title !== undefined && !patch.title.trim()) return null;
  if (patch.key !== undefined && [...patch.key.trim()].length > 1) return null;
  if (patch.submenu) {
    const sub = menuOf(s, patch.submenu);
    if (!sub || sub.kind !== "drop" || sub.id === menu) return null;
  }
  return withMenu(s, menu, (m) => {
    const i = m.items.findIndex((it) => it.id === item);
    if (i < 0) return null;
    const next: MenuItem = { ...m.items[i] };
    if (patch.title !== undefined) next.title = patch.title.trim();
    for (const k of ["key", "submenu"] as const) {
      const v = patch[k]?.trim();
      if (v === undefined) continue;
      if (v) next[k] = k === "key" ? v.toLocaleUpperCase("ru") : v;
      else delete next[k];
    }
    if (JSON.stringify(next) === JSON.stringify(m.items[i])) return null;
    const items = m.items.slice();
    items[i] = next;
    return { ...m, items };
  });
}

/**
 * «Убрать пункт»: its frames, the level it opens and its overrides go on every scene.
 *
 * @param s - The scenario.
 * @param menu - The description id.
 * @param item - The item id.
 * @returns The new scenario or `null`.
 */
export function removeMenuItem(s: Scenario, menu: string, item: string): Scenario | null {
  const next = withMenu(s, menu, (m) => (m.items.some((it) => it.id === item) ? { ...m, items: m.items.filter((it) => it.id !== item) } : null));
  if (!next) return null;
  const gone = new Set([item]);
  return everyScene(next, (sc) => (sc.menus ? withPlaces(sc, sc.menus.map((p) => dropItems(p, gone, gone))) : sc));
}

/**
 * The place of a menu on a scene.
 *
 * @param sc - The scene.
 * @param menu - The description id.
 * @returns The place, if any.
 */
export const placeOf = (sc: Scene, menu: string): MenuPlace | undefined => sc.menus?.find((p) => p.menu === menu);

/**
 * Places a menu bar or a context menu on a scene. A second menu bar, a `drop` description (it stands as a level of
 * the menu that opens it) and a repeat are refused.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param menu - The description id.
 * @returns The new scenario or `null`.
 */
export function placeMenu(s: Scenario, device: string, scene: string, menu: string): Scenario | null {
  const m = menuOf(s, menu);
  if (!m || m.kind === "drop") return null;
  return withSceneOf(s, device, scene, (sc) => {
    if (placeOf(sc, menu)) return null;
    if (m.kind === "bar" && sc.menus?.some((p) => menuOf(s, p.menu)?.kind === "bar")) return null;
    const place: MenuPlace = m.kind === "context" ? { menu, on: [] } : { menu, items: [] };
    return { ...sc, menus: [...(sc.menus ?? []), place] };
  });
}

/**
 * Removes the place of a menu from a scene.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param menu - The description id.
 * @returns The new scenario or `null`.
 */
export function removeMenuPlace(s: Scenario, device: string, scene: string, menu: string): Scenario | null {
  return withSceneOf(s, device, scene, (sc) => (placeOf(sc, menu) ? withPlaces(sc, sc.menus!.filter((p) => p.menu !== menu)) : null));
}

/**
 * Changes the place of a menu on a scene.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param menu - The description id.
 * @param fn - The new place; `null` — no change.
 * @returns The new scenario or `null`.
 */
function withPlace(s: Scenario, device: string, scene: string, menu: string, fn: (p: MenuPlace) => MenuPlace | null): Scenario | null {
  return withSceneOf(s, device, scene, (sc) => {
    const i = sc.menus?.findIndex((p) => p.menu === menu) ?? -1;
    if (i < 0) return null;
    const next = fn(sc.menus![i]);
    if (!next || JSON.stringify(next) === JSON.stringify(sc.menus![i])) return null;
    const menus = sc.menus!.slice();
    menus[i] = next;
    return { ...sc, menus };
  });
}

/**
 * The items a level of a place shows: of the bar itself (`level` absent), of the submenu an item opens, or — the root
 * of a context menu, whose level `item` is the menu's own id — of the context menu.
 *
 * @param s - The scenario.
 * @param menu - The description of the place.
 * @param level - The item that opens the level, or the menu id; absent — the place's own frames.
 * @returns The items in description order.
 */
export function levelItems(s: Scenario, menu: string, level?: string): MenuItem[] {
  const m = menuOf(s, menu);
  if (!m) return [];
  if (level === undefined || level === menu) return m.items;
  const opener = (s.menus ?? []).flatMap((d) => d.items).find((it) => it.id === level);
  return opener?.submenu ? menuOf(s, opener.submenu)?.items ?? [] : [];
}

/**
 * Sets or removes the frame of an item: on the screenshot (`level` absent) or on the picture of a level. Frames stay
 * in the order of the items of the description.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param menu - The description of the place.
 * @param level - The item opening the level, the menu id for the root of a context menu, or `undefined`.
 * @param item - The item id.
 * @param frame - The frame in scene pixels, or `null` — «Убрать рамку».
 * @returns The new scenario or `null`.
 */
export function setItemFrame(
  s: Scenario, device: string, scene: string, menu: string, level: string | undefined, item: string, frame: Frame | null,
): Scenario | null {
  const order = levelItems(s, menu, level).map((it) => it.id);
  if (!order.includes(item)) return null;
  const write = (list: MenuItemPlace[] | undefined): MenuItemPlace[] => {
    const rest = (list ?? []).filter((f) => f.item !== item);
    const all = frame ? [...rest, { item, x: Math.round(frame.x), y: Math.round(frame.y), w: Math.round(frame.w), h: Math.round(frame.h) }] : rest;
    return all.sort((a, b) => order.indexOf(a.item) - order.indexOf(b.item));
  };
  return withPlace(s, device, scene, menu, (p) => {
    if (level === undefined) return { ...p, items: write(p.items) };
    const i = p.levels?.findIndex((l) => l.item === level) ?? -1;
    if (i < 0) return null;
    const levels = p.levels!.slice();
    levels[i] = { ...levels[i], items: write(levels[i].items) };
    return { ...p, levels };
  });
}

/**
 * Sets the picture and the place of a level, adding the level when it is new.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param menu - The description of the place.
 * @param level - The item opening the level, or the menu id for the root of a context menu.
 * @param patch - The picture and the corner.
 * @returns The new scenario or `null`.
 */
export function setLevel(
  s: Scenario, device: string, scene: string, menu: string, level: string, patch: { media?: string; x?: number; y?: number },
): Scenario | null {
  return withPlace(s, device, scene, menu, (p) => {
    const levels = (p.levels ?? []).slice();
    const i = levels.findIndex((l) => l.item === level);
    if (i < 0) {
      if (!patch.media) return null;
      levels.push({ item: level, media: patch.media, x: Math.round(patch.x ?? 0), y: Math.round(patch.y ?? 0), items: [] });
    } else {
      const l = levels[i];
      const x = patch.x === undefined ? l.x : Math.round(patch.x);
      const y = patch.y === undefined ? l.y : Math.round(patch.y);
      const dx = x - l.x;
      const dy = y - l.y;
      // The frames lie inside the picture: they move with it.
      levels[i] = { ...l, media: patch.media ?? l.media, x, y, items: l.items.map((f) => ({ ...f, x: f.x + dx, y: f.y + dy })) };
    }
    return { ...p, levels };
  });
}

/**
 * Removes a level with its frames.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param menu - The description of the place.
 * @param level - The item opening the level.
 * @returns The new scenario or `null`.
 */
export function removeLevel(s: Scenario, device: string, scene: string, menu: string, level: string): Scenario | null {
  return withPlace(s, device, scene, menu, (p) => {
    if (!p.levels?.some((l) => l.item === level)) return null;
    const next = { ...p, levels: p.levels.filter((l) => l.item !== level) };
    if (!next.levels.length) delete (next as MenuPlace).levels;
    return next;
  });
}

/**
 * «Открывается на» of a context menu place: `zone:<id>`, `field:<field>`, `element:<id>` or `scene`. «Вся сцена»
 * excludes the other objects (card 7.12).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param menu - The description of the place.
 * @param on - The objects.
 * @returns The new scenario or `null`.
 */
export function setContextOn(s: Scenario, device: string, scene: string, menu: string, on: readonly string[]): Scenario | null {
  const list = on.includes("scene") ? ["scene"] : [...new Set(on)];
  return withPlace(s, device, scene, menu, (p) => ({ ...p, on: list }));
}

/**
 * Overrides the reactions of an item on this scene, or returns them «как в описании» (`null`).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param menu - The description of the place.
 * @param item - The item id.
 * @param reactions - The reactions on this scene, or `null`.
 * @returns The new scenario or `null`.
 */
export function setOverride(
  s: Scenario, device: string, scene: string, menu: string, item: string, reactions: Reactions | null,
): Scenario | null {
  return withPlace(s, device, scene, menu, (p) => {
    const o = { ...(p.override ?? {}) };
    if (reactions) o[item] = reactions;
    else if (item in o) delete o[item];
    else return null;
    const next = { ...p };
    if (Object.keys(o).length) next.override = o;
    else delete next.override;
    return next;
  });
}

/**
 * Overrides the reactions of an item at one row of the scrolling element a context menu stands on (decision 111), or
 * takes them away (`null`); a row left without items goes.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param menu - The description of the place.
 * @param row - The zone of the row: a zone inside an element the menu opens on.
 * @param item - The item id.
 * @param reactions - The reactions at the row, or `null`.
 * @returns The new scenario or `null`.
 */
export function setRowOverride(
  s: Scenario, device: string, scene: string, menu: string, row: string, item: string, reactions: Reactions | null,
): Scenario | null {
  return withPlace(s, device, scene, menu, (p) => (reactions === null && !p.rows?.[row]?.[item] ? null : withRowReactions(p, row, item, reactions)));
}

/**
 * Takes every override of a row away (card 18.10, «Убрать переопределение»).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param menu - The description of the place.
 * @param row - The zone of the row.
 * @returns The new scenario or `null`.
 */
export function removeRow(s: Scenario, device: string, scene: string, menu: string, row: string): Scenario | null {
  return withPlace(s, device, scene, menu, (p) => {
    if (!p.rows?.[row]) return null;
    const { [row]: _drop, ...rest } = p.rows;
    const next = { ...p };
    if (Object.keys(rest).length) next.rows = rest;
    else delete next.rows;
    return next;
  });
}

/**
 * The rows a context place can override reactions at (decision 111): the zones inside the scrolling elements it opens
 * on, in the order of the scene, that do not copy text.
 *
 * @param sc - The scene.
 * @param place - The place.
 * @returns The zones.
 */
export function rowZones(sc: Scene, place: MenuPlace): Zone[] {
  const els = new Set((place.on ?? []).filter((o) => o.startsWith("element:")).map((o) => o.slice(8)));
  return (sc.zones ?? []).filter((z) => z.in !== undefined && els.has(z.in) && z.copyText === undefined);
}

/**
 * The scenes where a description stands: as a place, or as a level opened from a place.
 *
 * @param s - The scenario.
 * @param menu - The description id.
 * @returns Device, scene and the place holding it.
 */
export function menuWhere(s: Scenario, menu: string): { device: string; scene: string; place: string; level?: string }[] {
  const openers = new Set((s.menus ?? []).flatMap((d) => d.items.filter((it) => it.submenu === menu).map((it) => it.id)));
  const out: { device: string; scene: string; place: string; level?: string }[] = [];
  for (const v of s.variants) {
    for (const sc of v.scenes) {
      for (const p of sc.menus ?? []) {
        if (p.menu === menu) out.push({ device: v.id, scene: sc.id, place: p.menu });
        for (const l of p.levels ?? []) if (openers.has(l.item)) out.push({ device: v.id, scene: sc.id, place: p.menu, level: l.item });
      }
    }
  }
  return out;
}

/** A place of a menu on a scene, as a selection names it. */
export interface PlaceAt {
  device: string;
  scene: string;
  menu: string;
}

/**
 * The level whose frames «Расставить рамки» of a place sets: the screenshot of a menu bar (`undefined`), or the
 * picture of a context menu — the root level named by the menu's own id (card 7.5).
 *
 * @param s - The scenario.
 * @param menu - The description of the place.
 * @returns The level, or `undefined`.
 */
export function placeLevel(s: Scenario, menu: string): string | undefined {
  return menuOf(s, menu)?.kind === "context" ? menu : undefined;
}

/**
 * Why «Расставить рамки» of a place or a level is unavailable (card 3.24): a description without items has nothing to
 * frame, a context menu without its picture has nowhere to put the frames.
 *
 * @param s - The scenario.
 * @param at - The place.
 * @param level - The level, as {@link levelItems} takes it.
 * @returns The reason, or `false`.
 */
export function framesBlocked(s: Scenario, at: PlaceAt, level: string | undefined): string | false {
  if (!levelItems(s, at.menu, level).length) return "В описании меню нет пунктов";
  if (level === undefined) return false;
  const place = sceneMenus(s, at).find((p) => p.menu === at.menu);
  return place?.levels?.some((l) => l.item === level) ? false : "Сначала выберите картинку меню";
}

/**
 * The item «Расставить рамки» starts with (cards 7.5, 7.9, 3.24): the asked one, with its frame selected for edits when
 * it has one; otherwise the first item without a frame, to be drawn, or — every item framed — the first one, for edits.
 *
 * @param s - The scenario.
 * @param at - The place.
 * @param level - The level, as {@link levelItems} takes it.
 * @param item - The item asked for: the frame row the menu was opened on.
 * @returns The item and whether its frame is edited, not drawn.
 */
export function framePick(s: Scenario, at: PlaceAt, level: string | undefined, item?: string): { item: string | null; edit: boolean } {
  const place = sceneMenus(s, at).find((p) => p.menu === at.menu);
  const list = level === undefined ? place?.items ?? [] : place?.levels?.find((l) => l.item === level)?.items ?? [];
  const framed = new Set(list.map((x) => x.item));
  const items = levelItems(s, at.menu, level);
  const first = item !== undefined && items.some((it) => it.id === item)
    ? item
    : items.find((it) => !framed.has(it.id))?.id ?? items[0]?.id ?? null;
  return { item: first, edit: first !== null && framed.has(first) };
}

/**
 * The menu places of a scene.
 *
 * @param s - The scenario.
 * @param at - The device and the scene.
 * @returns The places; none for a missing scene.
 */
function sceneMenus(s: Scenario, at: { device: string; scene: string }): MenuPlace[] {
  return s.variants.find((v) => v.id === at.device)?.scenes.find((sc) => sc.id === at.scene)?.menus ?? [];
}

/**
 * The description a level shows (cards 7.4, 3.24): the submenu its item opens; for the root of a context menu — the
 * menu itself.
 *
 * @param s - The scenario.
 * @param menu - The description of the place.
 * @param level - The item opening the level, or the menu id.
 * @returns The description id, or `undefined` when the item opens nothing.
 */
export function levelMenu(s: Scenario, menu: string, level: string): string | undefined {
  if (level === menu) return menu;
  return (s.menus ?? []).flatMap((d) => d.items).find((it) => it.id === level)?.submenu;
}
