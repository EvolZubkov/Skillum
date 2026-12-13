/**
 * @module features/sim-editor/window/menus
 * @description The composition of the editor's menu bar (cards 3.6–3.9, 3.12, 3.17): menus, items in
 * the wireframe's order, access keys, shortcut labels from the key map, and what is open in the
 * present state of the window. An item whose action belongs to a later stage of the plan stands in its
 * place and is disabled (plan Э2, decision Э2-9); the parts Р-8 names for steps Р2 and Р5 (costs, the
 * efficiency threshold, tablets and phones) do not appear at all.
 */
import { shortcutOf, type KeyCommand } from "../keymap";

/** What an item runs. Key commands share their names with the key map. */
export type MenuCommand =
  | KeyCommand
  | "revert" | "exportFile" | "loadFile" | "close"
  | "showFields" | "showZones" | "showOrder" | "showFocus" | "toggleChecks"
  | "insertElement" | "insertZone" | "insertFieldPlace" | "insertKey" | "insertMenu"
  | "insertScene" | "insertStage" | "insertRoute" | "insertGoalCheck" | "insertDevice"
  | "runDevice" | "recordRoute" | "showOptimum" | "authorGuide"
  | "addScene" | "makeStart" | "makeFinal" | "moveToStage";

/** An item of a menu. */
export interface MenuEntry {
  kind: "item";
  command: MenuCommand;
  /** The label; the access key is the character at `accessIndex`. */
  label: string;
  /** Index of the underlined character, if the item has an access key. */
  accessIndex?: number;
  /** A lucide icon name. */
  icon?: string;
  shortcut?: string;
  /** Disabled; a string is the tip that says why. */
  disabled?: boolean | string;
  /** A check box item and its state. */
  checked?: boolean;
  /** Opens a submenu. */
  submenu?: boolean;
  /** A destructive action, drawn red. */
  danger?: boolean;
}

/**
 * A ref callback that puts the tip of a disabled item on its button. The DS `MenuItem` takes `title` as
 * the item's label, so the native tip is set on the element itself.
 *
 * @param entry - The menu item.
 * @returns The ref callback.
 */
export function tipRef(entry: MenuEntry): (el: HTMLElement | null) => void {
  const tip = typeof entry.disabled === "string" ? entry.disabled : null;
  return (el) => {
    if (!el) return;
    if (tip) el.setAttribute("title", tip);
    else el.removeAttribute("title");
  };
}

/** A divider between groups. */
export interface MenuDividerEntry {
  kind: "divider";
}

/** A menu of the menu bar. */
export interface EditorMenu {
  title: string;
  entries: (MenuEntry | MenuDividerEntry)[];
}

/** What the menus depend on. */
export interface MenuState {
  canSave: boolean;
  saveHint: string;
  canPublish: boolean;
  publishHint: string;
  /** There are edits after the published version, saved or not. */
  canRevert: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** The selection is a scene (duplicate, delete, rename). */
  sceneSelected: boolean;
  /** Problems of the checks exist (F8, Shift+F8). */
  hasProblems: boolean;
  leftPanel: boolean;
  rightPanel: boolean;
  checksPanel: boolean;
  /** The scenario has more than one device. */
  manyDevices: boolean;
}

export const DIV: MenuDividerEntry = { kind: "divider" };

/**
 * An item, with the shortcut of its key command and the access key found in the label by `&`.
 *
 * @param command - What it runs.
 * @param label - The label; `&` marks the access key.
 * @param icon - A lucide icon name.
 * @param extra - The rest of the entry.
 * @returns The entry.
 */
export function item(command: MenuCommand, label: string, icon: string | undefined, extra: Partial<MenuEntry> = {}): MenuEntry {
  const at = label.indexOf("&");
  const entry: MenuEntry = { kind: "item", command, label: label.replace("&", ""), icon, ...extra };
  if (at >= 0) entry.accessIndex = at;
  const shortcut = shortcutOf(command as KeyCommand);
  if (shortcut && entry.shortcut === undefined) entry.shortcut = shortcut;
  return entry;
}

/**
 * The menus of the menu bar for the present state.
 *
 * @param s - The state.
 * @returns «Файл», «Правка», «Вид», «Вставка», «Сценарий», «Справка».
 */
export function editorMenus(s: MenuState): EditorMenu[] {
  const later = true;
  return [
    {
      title: "Файл",
      entries: [
        item("save", "&Сохранить", "save", { disabled: s.canSave ? false : s.saveHint }),
        item("publish", "&Опубликовать", "upload", { disabled: s.canPublish ? false : s.publishHint }),
        item("revert", "&Вернуть опубликованную версию…", "history", { disabled: s.canRevert ? false : "Изменений после публикации нет" }),
        DIV,
        item("exportFile", "Вы&грузить", "download"),
        item("loadFile", "&Загрузить…", "upload"),
        DIV,
        item("close", "За&крыть", "x"),
      ],
    },
    {
      title: "Правка",
      entries: [
        item("undo", "Отменить", "undo-2", { disabled: !s.canUndo }),
        item("redo", "Повторить", "redo-2", { disabled: !s.canRedo }),
        DIV,
        item("cut", "Вырезать", "scissors", { disabled: later }),
        item("copy", "Копировать", "copy", { disabled: later }),
        item("paste", "Вставить", "clipboard-paste", { disabled: later }),
        item("duplicate", "Дублировать", "copy-plus", { disabled: !s.sceneSelected }),
        item("delete", "Удалить", "trash-2", { disabled: !s.sceneSelected }),
        DIV,
        item("selectAll", "Выделить всё на сцене", "square-dashed-mouse-pointer", { disabled: later }),
      ],
    },
    {
      title: "Вид",
      entries: [
        item("viewScene", "Сцена", "square-mouse-pointer"),
        item("viewMap", "Карта", "waypoints"),
        item("viewGallery", "Галерея изображений", "layout-grid"),
        DIV,
        item("showFields", "Показывать поля", undefined, { checked: true, disabled: later }),
        item("showZones", "Показывать зоны действий", undefined, { checked: true, disabled: later }),
        item("showOrder", "Показывать порядок обхода", undefined, { checked: false, disabled: later }),
        item("showFocus", "Показывать вид в фокусе", undefined, { checked: false, disabled: later }),
        DIV,
        item("fitWindow", "Вписать в окно", "maximize", { disabled: later }),
        DIV,
        item("toggleLeft", "Левая панель", undefined, { checked: s.leftPanel }),
        item("toggleRight", "Панель свойств", undefined, { checked: s.rightPanel }),
        item("toggleChecks", "Проверки", undefined, { checked: s.checksPanel }),
      ],
    },
    {
      title: "Вставка",
      entries: [
        item("insertElement", "Элемент", "image", { submenu: true, disabled: later }),
        item("insertZone", "Зона", "square-dashed", { submenu: true, disabled: later }),
        item("insertFieldPlace", "Поле на сцене…", "rectangle-ellipsis", { disabled: later }),
        DIV,
        item("insertKey", "Сочетание клавиш", "keyboard", { disabled: later }),
        item("insertMenu", "Меню", "square-menu", { submenu: true, disabled: later }),
        DIV,
        item("insertScene", "Сцена", "square-mouse-pointer"),
        item("insertStage", "Этап", "layers", { disabled: later }),
        item("insertRoute", "Маршрут", "route", { disabled: later }),
        item("insertGoalCheck", "Проверка цели", "circle-check", { disabled: later }),
        item("insertDevice", "Устройство", "monitor-smartphone", { disabled: later }),
      ],
    },
    {
      title: "Сценарий",
      entries: [
        item("runFromStart", "Тестовый &прогон с начала", "monitor-play", { disabled: later }),
        item("runFromScene", "Тестовый прогон с &текущей сцены", "square-play", { disabled: later }),
        ...(s.manyDevices ? [item("runDevice", "&Устройство прогона", "monitor-smartphone", { submenu: true, disabled: later })] : []),
        DIV,
        item("recordRoute", "&Записать маршрут…", "circle-dot", { disabled: later }),
        item("showOptimum", "Показать &оптимум на карте", "sparkles", { disabled: later }),
        DIV,
        item("nextProblem", "Сле&дующая проблема", "arrow-down", { disabled: !s.hasProblems }),
        item("prevProblem", "Пр&едыдущая проблема", "arrow-up", { disabled: !s.hasProblems }),
        DIV,
        item("scenarioProps", "&Свойства сценария", "settings-2"),
      ],
    },
    {
      title: "Справка",
      entries: [
        item("keysHelp", "Сочетания &клавиш", "keyboard"),
        item("authorGuide", "&Руководство автора", "book-open"),
      ],
    },
  ];
}

/** Russian letters of the physical keys, for access keys pressed on any layout. */
const RU_BY_CODE: Record<string, string> = {
  KeyQ: "й", KeyW: "ц", KeyE: "у", KeyR: "к", KeyT: "е", KeyY: "н", KeyU: "г", KeyI: "ш", KeyO: "щ", KeyP: "з",
  BracketLeft: "х", BracketRight: "ъ", KeyA: "ф", KeyS: "ы", KeyD: "в", KeyF: "а", KeyG: "п", KeyH: "р", KeyJ: "о",
  KeyK: "л", KeyL: "д", Semicolon: "ж", Quote: "э", KeyZ: "я", KeyX: "ч", KeyC: "с", KeyV: "м", KeyB: "и", KeyN: "т",
  KeyM: "ь", Comma: "б", Period: "ю",
};

/**
 * The Russian letter of a physical key, whatever the layout.
 *
 * @param code - `KeyboardEvent.code`.
 * @returns The letter, or `null`.
 */
export function letterOf(code: string): string | null {
  return RU_BY_CODE[code] ?? null;
}

/**
 * The item a letter picks in an open menu: the one whose access key it is.
 *
 * @param menu - The open menu.
 * @param letter - The letter pressed.
 * @returns The entry, or `null`.
 */
export function entryByAccessKey(menu: EditorMenu, letter: string): MenuEntry | null {
  const l = letter.toLowerCase();
  for (const e of menu.entries) {
    if (e.kind === "item" && e.accessIndex !== undefined && e.label[e.accessIndex].toLowerCase() === l) return e;
  }
  return null;
}

/**
 * The menu Alt and a letter opens: the first whose title starts with it.
 *
 * @param menus - The menus.
 * @param letter - The letter.
 * @returns The index, or -1.
 */
export function menuByLetter(menus: readonly EditorMenu[], letter: string): number {
  const l = letter.toLowerCase();
  return menus.findIndex((m) => m.title[0].toLowerCase() === l);
}
