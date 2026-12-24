/**
 * @module features/sim-editor/window/context-place-items
 * @description The lists the properties of a context menu place open at a button (cards 7.12 and 18.10).
 *
 * - «Добавить объект» (7.12): the objects of the scene the menu can open on — «Зоны», «Элементы», «Вся сцена»; an
 *   object the place already has is greyed with «уже добавлен». A zone that copies text is not offered: it has no
 *   actions of its own.
 * - «Переопределить у строки» (18.10, decision 111): the rows of the scrolling elements the menu opens on — the zones
 *   inside them — each with a submenu of the items; an item the row already overrides is greyed with «своё».
 *
 * Pure: the editor window opens the list and runs its commands (`contextAddObject`, `contextAddRow`).
 */
import type { MenuDef, MenuPlace, Scenario, Scene } from "@shared/sim/contract";
import { rowZones } from "../document/menus";
import type { MenuEntry, PopupEntry } from "./menus";

/**
 * The items of «Добавить объект» of a context menu place (card 7.12).
 *
 * @param sc - The scene.
 * @param place - The place.
 * @returns The entries: groups of zones and elements, then the whole scene.
 */
export function contextObjectItems(sc: Scene, place: MenuPlace): PopupEntry[] {
  const on = new Set(place.on ?? []);
  const whole = on.has("scene");
  const item = (o: string, label: string, icon: string): MenuEntry => ({
    kind: "item", command: "contextAddObject", arg: o, label, icon,
    ...(on.has(o) ? { disabled: true, meta: "уже добавлен" } : whole ? { disabled: "Меню открывается на всей сцене" } : {}),
  });
  const zones = (sc.zones ?? []).filter((z) => z.copyText === undefined).map((z) => item(`zone:${z.id}`, z.title ?? z.id, "mouse-pointer-click"));
  const elements = (sc.elements ?? []).map((e) => item(`element:${e.id}`, e.id, e.scroll === "x" ? "arrow-left-right" : e.scroll === "y" ? "arrow-down-up" : "image"));
  const out: PopupEntry[] = [];
  if (zones.length) out.push({ kind: "label", label: "Зоны" }, ...zones, { kind: "divider" });
  if (elements.length) out.push({ kind: "label", label: "Элементы" }, ...elements, { kind: "divider" });
  out.push({ kind: "item", command: "contextAddObject", arg: "scene", label: "Вся сцена", icon: "square-dashed", ...(whole ? { disabled: true, meta: "уже добавлена" } : {}) });
  return out;
}

/**
 * The items of «Переопределить у строки» (card 18.10): the rows with a submenu of the items to override there.
 *
 * @param s - The scenario.
 * @param sc - The scene.
 * @param place - The place on a scrolling element.
 * @returns The entries, or a note when the element holds no zones.
 */
export function contextRowItems(s: Scenario, sc: Scene, place: MenuPlace): PopupEntry[] {
  const defs = new Map((s.menus ?? []).map((m): [string, MenuDef] => [m.id, m]));
  const items: { id: string; title: string }[] = [];
  const walk = (id: string, seen: Set<string>) => {
    if (seen.has(id)) return;
    seen.add(id);
    for (const it of defs.get(id)?.items ?? []) {
      if (it.submenu !== undefined) walk(it.submenu, seen);
      else items.push({ id: it.id, title: it.title });
    }
  };
  walk(place.menu, new Set());
  const rows = rowZones(sc, place);
  if (!rows.length) return [{ kind: "note", text: "Внутри прокрутки нет зон: нарисуйте зону строки в рамке элемента" }];
  return [
    { kind: "label", label: "Строка" },
    ...rows.map((z): MenuEntry => ({
      kind: "item", command: "contextAddRow", label: z.title ?? z.id, icon: "mouse-pointer-click", submenu: true,
      ...(place.rows?.[z.id] ? { meta: "своё" } : {}),
      children: items.map((it): MenuEntry => ({
        kind: "item", command: "contextAddRow", arg: `${z.id}/${it.id}`, label: it.title,
        ...(place.rows?.[z.id]?.[it.id] ? { disabled: true, meta: "своё" } : {}),
      })),
    })),
  ];
}
