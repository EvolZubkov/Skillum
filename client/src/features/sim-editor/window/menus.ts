/**
 * @module features/sim-editor/window/menus
 * @description The composition of the editor's menu bar (cards 3.6–3.9, 3.12, 3.17): menus, items in
 * the wireframe's order, access keys, shortcut labels from the key map, and what is open in the
 * present state of the window. An item whose action belongs to a later stage of the plan stands in its
 * place and is disabled (plan Э2, decision Э2-9); the parts Р-8 names for steps Р2 and Р5 (costs, the
 * efficiency threshold, tablets and phones) do not appear at all.
 */
import { shortcutOf, type KeyCommand } from "../keymap";
import { insertObjectItems } from "../canvas/menus";

/** What an item runs. Key commands share their names with the key map. */
export type MenuCommand =
  | KeyCommand
  | "revert" | "exportFile" | "loadFile" | "close"
  /** The recording import (plan of the recording import, task Р13): «Файл › Импортировать…», «Справка › Рекордер…». */
  | "importRecording" | "recorderHelp"
  /** The row menu of the import window (task Р15, card 19.26). */
  | "recRowUp" | "recRowDown" | "recRowCrop" | "recRowSkip"
  | "layerAll" | "layerRoute" | "levelRoute" | "transFilter" | "showExits" | "showMinimap"
  | "showFields" | "showZones" | "showOrder" | "showFocus" | "toggleChecks" | "toggleTheme" | "setTheme" | "addToFocus"
  /** A context menu place (cards 7.12, 18.10): `arg` — the object, or `<zone>/<item>` of a row. */
  | "contextAddObject" | "contextAddRow"
  | "newMenuBar" | "newMenuDrop" | "newMenuContext" | "placeMenu"
  | "insertElement" | "insertZone" | "insertFieldPlace" | "insertKey" | "insertMenu" | "insertPanorama"
  | "insertScene" | "insertStage" | "insertRoute" | "insertGoalCheck" | "insertDevice"
  | "runDevice" | "recordRoute" | "showOptimum" | "authorGuide" | "showRoute"
  | "addScene" | "makeStart" | "makeFinal" | "moveToStage"
  | "toolSelect" | "toolRect" | "toolEllipse" | "toolPolygon" | "toolField"
  | "toggleHidden" | "toggleShadow" | "bindElement" | "reactions" | "addVertex" | "removeVertex"
  | "insertZoneRect" | "insertZoneEllipse" | "insertZonePolygon"
  | "insertElementFile" | "insertElementGallery" | "insertElementClipboard"
  | "replaceFile" | "replaceGallery" | "replaceClipboard"
  | "mediaPreview" | "mediaRename" | "mediaMove" | "mediaFragment" | "mediaReplace" | "mediaCopy" | "mediaDelete"
  | "folderOpen" | "folderNew" | "folderUpload" | "folderRename" | "folderDelete"
  | "galleryView"
  | "newFieldText" | "newFieldCheck" | "newFieldChoice"
  /** The field pick (card 5.8): a field of the scenario (`arg` — its id), or a new one (`arg` — its kind). */
  | "pickField" | "pickNewField"
  /** «Открыть поле сценария» of a field place (card 3.15). */
  | "openFieldDef"
  /** «…» of an event of the «Реакции» tab (plan Э4, task 4). */
  | "rxAddEffect" | "rxAddCase" | "rxSource" | "rxClear"
  /** «Записать сочетание» of a key binding (plan Э4, task 5). */
  | "recordKey"
  /** Devices (plan Э7, task 6): a preset (`arg` — its key), «Своё устройство…», copying scenes, removing a device. */
  | "addDevice" | "customDevice" | "copyFromDevice" | "deleteDevice"
  /**
   * The rows of menus (card 3.24): «Открыть описание» of a place or a level, «Расставить рамки» (`arg` — the item whose
   * frame opens for edits), «Заменить картинку…» of a level, «Убрать рамку» (`arg` — the item).
   */
  | "openMenuDef" | "pickFrames" | "replaceLevelPicture" | "removeFrame"
  /** The arrow of a new transition on the map (stage Э8; cards 10.9, 10.22): its route (`arg`), its action (`arg` — index). */
  | "linkRoute" | "linkAction"
  /** A new link or a moved end on the canvas (cards 6.18, 6.19): the scene of «Выход на сцену…», the branch of «В какую ветку». */
  | "exitScene" | "exitBranch"
  /**
   * Consoles (stage К2, task 2; cards 17.1, 17.6, 17.15): «Вставка › Консоль ▸», a new console, putting one on the scene
   * (`arg` — its id), the «…» of a console, a mode, a command and a place.
   */
  | "insertConsole" | "newConsole" | "placeConsole" | "addConsoleMode" | "addConsoleCommand" | "addSubcommand"
  | "makeStartMode" | "openConsoleDef" | "openConsoleGraph"
  /** The session graph (card 17.6): a command on the spot, the command and the mode of a new arrow. */
  | "consoleAddHere" | "consoleOutCmd" | "consoleOutTo" | "consoleLink" | "consoleAddScope" | "newAttribute"
  /** The layer of a route on the graph (card 17.14): `arg` — the route id, `+` a new route, empty — the layer off. */
  | "consoleRoute";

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
  /** A colour swatch in place of the icon: the layer colour of a route (card 10.9). */
  swatch?: string;
  /** A sample of a line in place of the icon: the kinds of transitions in the filter of the map (card 10.35). */
  sample?: "solid" | "dashed";
  shortcut?: string;
  /** Disabled; a string is the tip that says why. */
  disabled?: boolean | string;
  /** A check box item and its state. */
  checked?: boolean;
  /** The check item is one of a group of choices: a radio item. */
  radio?: boolean;
  /** Opens a submenu. */
  submenu?: boolean;
  /** A destructive action, drawn red. */
  danger?: boolean;
  /** What the command acts on, when the item names it: the element a zone is bound to. */
  arg?: string;
  /** A short note at the right of the item: «уже на сцене» (card 5.8). */
  meta?: string;
  /** The items of the submenu the item opens. */
  children?: (MenuEntry | MenuDividerEntry)[];
  /** The menu stays open after the item runs: the check boxes of the route layers (card 10.13). */
  keepOpen?: boolean;
  /** A check box item keeps its icon beside the check: the toggles that left the toolbar for «Ещё» (card 3.28). */
  iconWithCheck?: boolean;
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

/** A caption of a group of items inside a menu: «Ведут в «Входящие»», «Создать» (card 10.22). */
export interface MenuLabelEntry {
  kind: "label";
  label: string;
}

/** A line of explanation inside a menu, wrapped to the width of the menu (card 10.22). */
export interface MenuNoteEntry {
  kind: "note";
  text: string;
}

/** What a menu opened at a point may hold: items, dividers, group captions and notes. */
export type PopupEntry = MenuEntry | MenuDividerEntry | MenuLabelEntry | MenuNoteEntry;

/** A menu of the menu bar. */
export interface EditorMenu {
  title: string;
  entries: (MenuEntry | MenuDividerEntry)[];
}

/** What the menus depend on. */
export interface MenuState {
  /** Why «Записать маршрут…» is unavailable; `false` — it is available (stage Э8, card 11.6). */
  recordHint?: string | false;
  /** Why «Показать оптимум на карте» is unavailable; `false` — it is available (stage Э8, card 10.10). */
  optimumHint?: string | false;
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
  /** The window is in the dark theme: «Вид › Тема ▸» marks «Тёмная», else «Светлая» (card 3.8). */
  darkTheme?: boolean;
  /** The scenario has more than one device. */
  manyDevices: boolean;
  /** «Сценарий › Устройство прогона ▸»: the devices, their sizes and scene counts (decision Э7-11). */
  runDevices?: { id: string; title: string; size: string; scenes: number }[];
  /** The device of the run. */
  runDevice?: string;
  /** Zones or elements of a scene are selected (cut, copy, duplicate, delete). */
  objectsSelected?: boolean;
  /** The window's clipboard of objects holds something and a scene is open to paste into. */
  canPaste?: boolean;
  /** A scene is open on the canvas: «Выделить всё на сцене», «Вписать в окно», the objects of «Вставка». */
  sceneOpen?: boolean;
  /** «Показывать зоны действий». */
  showZones?: boolean;
  /** «Показывать поля» (decision Э4-7). */
  showFields?: boolean;
  /** «Вставка › Меню ▸»: the descriptions a scene can place (plan Э7, task 5). */
  menuItems?: (MenuEntry | MenuDividerEntry)[];
  /** «Вставка › Устройство ▸»: the presets (plan Э7, task 6, card 9.2). */
  deviceItems?: (MenuEntry | MenuDividerEntry)[];
  /** «Вставка › Консоль ▸»: the consoles to put on the shown scene and «Новая консоль» (stage К2, cards 17.1, 17.15). */
  consoleItems?: (MenuEntry | MenuDividerEntry)[];
  /** «Вставка › Маршрут ▸»: the devices to put a new route into when there are several (plan Э7, task 7). */
  routeItems?: (MenuEntry | MenuDividerEntry)[];
  /** «Показывать порядок обхода» and «Показывать вид в фокусе» (plan Э7, task 4). */
  showOrder?: boolean;
  showFocus?: boolean;
  /** «Показывать выходы со сцены» (card 6.16). */
  showExits?: boolean;
  /** Why the test run cannot start (check errors, no scenes); `null` or absent — it can (decision Э5-2). */
  runHint?: string | null;
  /** A scene is shown, so «Тестовый прогон с текущей сцены» has a scene to start on. */
  sceneShown?: boolean;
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

/** Why a device cannot be played (decision Э7-11). */
export const NO_SCENES = "У устройства нет сцен";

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
        item("importRecording", "&Импортировать запись прохода…", "film"),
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
        item("cut", "Вырезать", "scissors", { disabled: !s.objectsSelected }),
        item("copy", "Копировать", "copy", { disabled: !s.objectsSelected }),
        item("paste", "Вставить", "clipboard-paste", { disabled: !s.canPaste }),
        item("duplicate", "Дублировать", "copy-plus", { disabled: !s.sceneSelected && !s.objectsSelected }),
        item("delete", "Удалить", "trash-2", { disabled: !s.sceneSelected && !s.objectsSelected }),
        DIV,
        item("selectAll", "Выделить всё на сцене", "square-dashed-mouse-pointer", { disabled: !s.sceneOpen }),
      ],
    },
    {
      title: "Вид",
      entries: [
        item("viewScene", "Сцена", "square-mouse-pointer"),
        item("viewMap", "Карта", "waypoints"),
        item("viewGallery", "Галерея изображений", "layout-grid"),
        DIV,
        item("showFields", "Показывать поля", undefined, { checked: s.showFields !== false, disabled: !s.sceneOpen }),
        item("showZones", "Показывать зоны действий", undefined, { checked: s.showZones !== false, disabled: !s.sceneOpen }),
        item("showExits", "Показывать выходы со сцены", undefined, { checked: s.showExits === true, disabled: !s.sceneOpen }),
        item("showOrder", "Показывать порядок обхода", undefined, { checked: s.showOrder === true, disabled: !s.sceneOpen }),
        item("showFocus", "Показывать вид в фокусе", undefined, { checked: s.showFocus === true, disabled: !s.sceneOpen }),
        DIV,
        item("fitWindow", "Вписать в окно", "maximize", { disabled: !s.sceneOpen }),
        DIV,
        item("toggleLeft", "Левая панель", undefined, { checked: s.leftPanel }),
        item("toggleRight", "Панель свойств", undefined, { checked: s.rightPanel }),
        item("toggleChecks", "Проверки", undefined, { checked: s.checksPanel }),
        DIV,
        {
          ...item("setTheme", "Тема", "sun-moon", { submenu: true }),
          children: [
            item("setTheme", "Тёмная", undefined, { arg: "dark", radio: true, checked: s.darkTheme === true }),
            item("setTheme", "Светлая", undefined, { arg: "light", radio: true, checked: s.darkTheme !== true }),
          ],
        },
      ],
    },
    {
      title: "Вставка",
      entries: [
        ...insertObjectItems().map((e) => ({ ...e, disabled: !s.sceneOpen })),
        item("insertPanorama", "Панорама из скриншотов…", "images", { disabled: !s.sceneOpen }),
        item("insertFieldPlace", "Поле на сцене…", "rectangle-ellipsis", { disabled: !s.sceneOpen }),
        DIV,
        item("insertKey", "Сочетание клавиш", "keyboard", { disabled: !s.sceneOpen }),
        { ...item("insertMenu", "Меню", "square-menu", { submenu: true, disabled: !s.sceneOpen || !s.menuItems?.length }), children: s.menuItems ?? [] },
        { ...item("insertConsole", "Консоль", "square-terminal", { submenu: true }), children: s.consoleItems ?? [item("newConsole", "Новая консоль", "plus")] },
        DIV,
        item("insertScene", "Сцена", "square-mouse-pointer"),
        item("insertStage", "Этап", "layers"),
        s.routeItems?.length
          ? { ...item("insertRoute", "Маршрут", "route", { submenu: true }), children: s.routeItems }
          : item("insertRoute", "Маршрут", "route"),
        item("insertGoalCheck", "Проверка цели", "circle-check", { disabled: later }),
        { ...item("insertDevice", "Устройство", "monitor-smartphone", { submenu: true }), children: s.deviceItems ?? [] },
      ],
    },
    {
      title: "Сценарий",
      entries: [
        item("runFromStart", "Тестовый &прогон с начала", "monitor-play", { disabled: s.runHint ?? false }),
        item("runFromScene", "Тестовый прогон с &текущей сцены", "square-play", { disabled: s.runHint ?? (s.sceneShown ? false : "Выделите сцену") }),
        ...(s.manyDevices ? [{
          ...item("runDevice", "&Устройство прогона", "monitor-smartphone", { submenu: true }),
          children: (s.runDevices ?? []).map((d) => item("runDevice", d.title, "monitor", {
            arg: d.id, radio: true, checked: d.id === s.runDevice, meta: d.size, disabled: d.scenes > 0 ? false : NO_SCENES,
          })),
        }] : []),
        DIV,
        item("recordRoute", "&Записать маршрут…", "circle-dot", { disabled: s.recordHint ?? later }),
        item("showOptimum", "Показать &оптимум на карте", "sparkles", { disabled: s.optimumHint ?? later }),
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
        item("recorderHelp", "Рекордер &прохода…", "film"),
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
