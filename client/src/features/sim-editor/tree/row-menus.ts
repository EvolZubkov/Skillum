/**
 * @module features/sim-editor/tree/row-menus
 * @description The menus of a tree row: «…» and the right click on a scene (card 3.4) and «+» of a
 * scene, «Добавить в сцену» (card 3.3), «+» of the «Поля» branch (plan Э4), «…» of an event of the «Реакции» tab
 * (plan Э4, task 4), «…» of a key binding (plan Э4, task 5), of a field, an operation and a goal check (cards 3.20, 3.22,
 * 3.23), of the rows of menus — a description, a place, a level and an item frame (card 3.24). Items whose action
 * belongs to a later stage stand in place,
 * disabled (plan Э2, decision Э2-9); «Переместить вверх» of the first row and «вниз» of the last, and
 * «Сделать стартовой» of the start scene are disabled too.
 */
import { insertObjectItems } from "../canvas/menus";
import type { Scenario, Scene } from "@shared/sim/contract";
import { presetChoices } from "../document/devices";
import { DIV, item, type MenuDividerEntry, type MenuEntry } from "../window/menus";

/** What the scene menu depends on. */
export interface SceneMenuState {
  isStart: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** «Вставить»: scenes were cut or copied in the tree. */
  canPaste?: boolean;
  /** «Переместить в этап ▸»: the stages with whether the scene is already in it (step Р2, card 3.4). */
  stages?: { id: string; title: string; current: boolean }[];
}

/**
 * «…» of a scene row (card 3.4).
 *
 * @param s - The state of the scene.
 * @returns The entries.
 */
export function sceneRowMenu(s: SceneMenuState): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("addScene", "Добавить сцену", "plus"),
    item("duplicate", "Дублировать", "copy-plus"),
    item("cut", "Вырезать", "scissors"),
    item("copy", "Копировать", "copy"),
    item("paste", "Вставить", "clipboard-paste", { disabled: s.canPaste === false ? "Сначала вырежьте или скопируйте сцену" : false }),
    item("rename", "Переименовать", "pencil"),
    DIV,
    item("moveUp", "Переместить вверх", "arrow-up", { disabled: !s.canMoveUp }),
    item("moveDown", "Переместить вниз", "arrow-down", { disabled: !s.canMoveDown }),
    {
      ...item("moveToStage", "Переместить в этап", "layers", { submenu: true, disabled: s.stages?.length ? false : "В сценарии нет этапов" }),
      children: (s.stages ?? []).map((st) => item("moveToStage", st.title, undefined, { arg: st.id, disabled: st.current ? "Сцена уже в этом этапе" : false })),
    },
    DIV,
    item("makeStart", "Сделать стартовой", "circle-play", { disabled: s.isStart }),
    DIV,
    item("delete", "Удалить", "trash-2", { danger: true }),
  ];
}

/**
 * «+» of the «Поля» branch: the kinds of a new field of the scenario (plan Э4, task 2), as «Новое поле ▸» of the choice
 * of a field names them (card 5.8).
 *
 * @returns The entries.
 */
export function fieldAddMenu(): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("newFieldText", "Текст", "text-cursor-input"),
    item("newFieldCheck", "Флажок", "square-check"),
    item("newFieldChoice", "Выбор", "circle-dot"),
  ];
}

/**
 * «+» of «Атрибуты системы» (card 17.11): the types of a new attribute; it is created at once, with no place.
 *
 * @returns The entries.
 */
export function attributeAddMenu(): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("newAttribute", "Текст", "text-cursor-input", { arg: "text" }),
    item("newAttribute", "Признак", "square-check", { arg: "check" }),
    item("newAttribute", "Выбор", "circle-dot", { arg: "choice" }),
  ];
}

/**
 * «…» of an event of the «Реакции» tab: what its panel does, and the source of the event.
 *
 * @param written - The event has reactions.
 * @param source - The event has a source other than the scene (a zone, a key binding, a field place).
 * @returns The entries.
 */
export function eventRowMenu(written: boolean, source: boolean): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("rxAddEffect", "Добавить реакцию", "plus", { disabled: written ? "У события уже есть реакции: добавляйте их в ветку" : false }),
    item("rxAddCase", "Добавить условие", "split"),
    DIV,
    item("rxSource", "Перейти к источнику", "arrow-right", { disabled: !source }),
    DIV,
    item("rxClear", "Убрать все реакции", "trash-2", { danger: true, disabled: !written }),
  ];
}

/**
 * «…» of a key binding row and of its inspector (card 7.1): record the combination, its reactions, remove it.
 *
 * @returns The entries.
 */
export function keyRowMenu(): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("recordKey", "Записать сочетание", "keyboard"),
    item("reactions", "Реакции…", "zap"),
    DIV,
    item("delete", "Удалить", "trash-2", { danger: true }),
  ];
}

/**
 * The menu of an operation row and of the «…» of its properties (plan Э4, task 6).
 *
 * @returns The entries.
 */
export function operationRowMenu(): (MenuEntry | MenuDividerEntry)[] {
  return [item("delete", "Удалить операцию", "trash-2", { danger: true })];
}

/**
 * The menu of a goal check row and of the «…» of its properties (plan Э4, task 6).
 *
 * @returns The entries.
 */
export function goalCheckRowMenu(): (MenuEntry | MenuDividerEntry)[] {
  return [item("delete", "Удалить проверку", "trash-2", { danger: true })];
}

/**
 * The menu of a field row of the «Поля» branch and of the «…» of its properties (card 3.20).
 *
 * @returns The entries.
 */
export function fieldRowMenu(): (MenuEntry | MenuDividerEntry)[] {
  return [item("delete", "Удалить поле", "trash-2", { danger: true })];
}

/**
 * «+» of a scene row: the types a scene holds (card 3.3); an element and a zone go into that scene (plan Э3, task 9).
 *
 * @returns The entries.
 */
export function sceneAddMenu(menus: (MenuEntry | MenuDividerEntry)[] = []): (MenuEntry | MenuDividerEntry)[] {
  return [
    ...insertObjectItems(),
    item("insertFieldPlace", "Поле на сцене…", "rectangle-ellipsis"),
    item("insertKey", "Сочетание клавиш", "keyboard"),
    { ...item("insertMenu", "Меню", "square-menu", { submenu: true, disabled: menus.length === 0 }), children: menus },
  ];
}

/**
 * «+» of the «Меню» branch of the scenario: the kinds of a new description, as «Вид меню» names them (card 7.7).
 *
 * @returns The entries.
 */
export function menuDefAddMenu(): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("newMenuBar", "Строка меню", "panel-top"),
    item("newMenuDrop", "Выпадающее", "square-menu"),
    item("newMenuContext", "Контекстное", "square-mouse-pointer"),
  ];
}

/** Why a menu cannot be placed on a scene. */
export const NO_MENUS = "Сначала опишите меню в узле «Меню» сценария";

/**
 * «Вставка › Меню ▸» and «Меню ▸» of «+» of a scene (plan Э7, task 5): the descriptions of menu bars and context menus;
 * one already on the scene, or a second menu bar, stands disabled with the reason. A `drop` description stands as a
 * level of the menu that opens it, not as a place.
 *
 * @param s - The scenario.
 * @param sc - The scene, if one is shown.
 * @returns The entries.
 */
export function placeMenuItems(s: Scenario, sc: Scene | undefined): (MenuEntry | MenuDividerEntry)[] {
  const defs = (s.menus ?? []).filter((m) => m.kind !== "drop");
  if (!defs.length) return [item("placeMenu", NO_MENUS, undefined, { disabled: true })];
  const hasBar = (sc?.menus ?? []).some((p) => s.menus?.find((m) => m.id === p.menu)?.kind === "bar");
  return defs.map((m) => {
    const placed = (sc?.menus ?? []).some((p) => p.menu === m.id);
    const why = !sc ? true : placed ? "Уже стоит на этой сцене" : m.kind === "bar" && hasBar ? "На сцене уже есть строка меню" : false;
    return { ...item("placeMenu", m.title ?? m.id, m.kind === "bar" ? "panel-top" : "square-mouse-pointer", { disabled: why }), arg: m.id };
  });
}

/**
 * «…» of a route row and of the route summary (card 3.16).
 *
 * @param s - Whether the route can move up and down in its list.
 * @returns The entries.
 */
export function routeRowMenu(s: { canMoveUp: boolean; canMoveDown: boolean }): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("rename", "Переименовать", "pencil"),
    item("duplicate", "Дублировать", "copy-plus"),
    DIV,
    item("moveUp", "Переместить вверх", "arrow-up", { disabled: !s.canMoveUp }),
    item("moveDown", "Переместить вниз", "arrow-down", { disabled: !s.canMoveDown }),
    DIV,
    item("showRoute", "Показать на карте", "map"),
    item("recordRoute", "Записать маршрут…", "circle-dot"),
    DIV,
    item("delete", "Удалить", "trash-2", { danger: true }),
  ];
}

/**
 * «В устройство: …» — where a new route goes when the scenario has several devices: «+» of «Маршруты» and «Вставка ›
 * Маршрут ▸» (card 10.2). With one device there is nothing to choose.
 *
 * @param s - The scenario.
 * @returns The entries; empty with one device.
 */
export function routeAddMenu(s: Scenario): (MenuEntry | MenuDividerEntry)[] {
  if (s.variants.length < 2) return [];
  return s.variants.map((v) => item("insertRoute", `В устройство: ${v.title}`, "monitor-smartphone", { arg: v.id }));
}

/**
 * «…» of a menu description in the «Меню» node of the scenario (card 3.24): removing it takes its places off every
 * scene in one change.
 *
 * @returns The entries.
 */
export function menuDefRowMenu(): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("rename", "Переименовать", "pencil"),
    DIV,
    item("delete", "Удалить", "trash-2", { danger: true }),
  ];
}

/**
 * «…» of a menu bar or a context menu placed on a scene (card 3.24).
 *
 * @param pick - Why «Расставить рамки» is unavailable, or `false`.
 * @returns The entries.
 */
export function menuPlaceRowMenu(pick: string | false): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("openMenuDef", "Открыть описание", "arrow-right"),
    item("pickFrames", "Расставить рамки", "square-dashed-mouse-pointer", { disabled: pick }),
    DIV,
    item("delete", "Убрать со сцены", "trash-2", { danger: true }),
  ];
}

/**
 * «…» of an expanded level of a menu place (card 3.24, drawn in `tree-menu-menu`).
 *
 * @param pick - Why «Расставить рамки» is unavailable, or `false`.
 * @returns The entries.
 */
export function menuLevelRowMenu(pick: string | false): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("openMenuDef", "Открыть описание", "arrow-right"),
    DIV,
    item("pickFrames", "Расставить рамки", "square-dashed-mouse-pointer", { disabled: pick }),
    item("replaceLevelPicture", "Заменить картинку…", "image"),
    DIV,
    item("delete", "Удалить уровень", "trash-2", { danger: true }),
  ];
}

/**
 * «…» of the frame of a menu item (card 3.24): «Расставить рамки» opens the mode with this frame selected for edits.
 *
 * @param itemId - The item whose frame the row is.
 * @returns The entries.
 */
export function menuFrameRowMenu(itemId: string): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("pickFrames", "Расставить рамки", "square-dashed-mouse-pointer", { arg: itemId }),
    DIV,
    item("removeFrame", "Убрать рамку", "trash-2", { arg: itemId, shortcut: "Delete", danger: true }),
  ];
}

/** Why «Своё устройство…» waits: its window is drawn, its code comes after the owner accepts it (decision Э7-2). */
const CUSTOM_LATER = "Появится на следующих этапах редактора";

/**
 * The presets of a new device (card 9.2): «+» of «Устройства» and «Вставка › Устройство ▸». A preset already in the
 * scenario is marked and disabled: devices are unique by preset.
 *
 * @param s - The scenario.
 * @returns The entries.
 */
export function deviceAddMenu(s: Scenario): (MenuEntry | MenuDividerEntry)[] {
  return [
    ...presetChoices(s).map((p) => item("addDevice", p.title, "monitor", {
      arg: p.key,
      meta: `${p.screen.w} × ${p.screen.h}`,
      disabled: p.used ? "Уже есть в сценарии" : false,
    })),
    DIV,
    item("customDevice", "Своё устройство…", "plus", { disabled: CUSTOM_LATER }),
  ];
}

/**
 * «…» of a device row in «Устройства» and of a device folder in a stage (card 9.5).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @returns The entries.
 */
export function deviceRowMenu(s: Scenario, device: string): (MenuEntry | MenuDividerEntry)[] {
  const alone = s.variants.length < 2;
  const others = s.variants.filter((v) => v.id !== device && v.scenes.length > 0).length;
  return [
    item("copyFromDevice", "Скопировать из устройства…", "copy", {
      arg: device,
      disabled: alone ? "Другого устройства нет: копировать не из чего" : !others ? "У других устройств нет сцен" : false,
    }),
    DIV,
    item("deleteDevice", "Удалить устройство", "trash-2", { arg: device, shortcut: "Delete", danger: true, disabled: alone ? "Единственное устройство удалить нельзя" : false }),
  ];
}
