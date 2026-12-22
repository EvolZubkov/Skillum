/**
 * @module features/sim-editor/canvas/menus
 * @description The context menus of the canvas and of the object rows of the tree (plan Э3, task 6; decision 104):
 * the menu of an object (4.12) and of several (only what they share), of an element with its layer order (4.15), of
 * the empty place with «Вставка ▸» at the point of the click (4.13), of a side of the selected polygon (4.14), of a
 * vertex (4.10), and of the zone and element rows of the tree (3.13, 3.14). Items, order, labels and the tips of
 * disabled items are those of the accepted wireframe; items of later stages stand in place, disabled (Э2-9). Stage Э4
 * adds the menu of a field place (3.15) — on the canvas and on its row — and the field pick (5.8).
 */
import type { Scene } from "@shared/sim/contract";
import { isSceneShot, layerMoves, type ObjectRef } from "../document/objects";
import { DIV, item, type MenuDividerEntry, type MenuEntry } from "../window/menus";
import { MIN_VERTICES } from "./geometry";

/** Entries of a menu. */
export type Entries = (MenuEntry | MenuDividerEntry)[];

/** What the menus depend on besides the objects. */
export interface CanvasMenuState {
  /** The window's clipboard of objects holds something. */
  canPaste: boolean;
  /** Why the test run cannot start; `null` or absent — it can (decision Э5-2). */
  runHint?: string | null;
  /** «Вставка › Меню ▸»: the descriptions the scene can place (plan Э7, task 5). */
  menuItems?: MenuEntry[];
}

/** The tip of «Вперёд» and «На передний план» at the top layer. */
export const TOP_TIP = "Элемент уже верхний";
/** The tip of «Назад» and «На задний план» right above the screenshot. */
export const BOTTOM_TIP = "Ниже только скриншот сцены";
/** The tip of the items the screenshot of a scene does not have (card 3.14). */
export const SHOT_TIP = "Скриншот сцены — всегда нижний слой";
/** The tip of «Дублировать» of a field place (card 3.15, decision 100). */
export const ONCE_TIP = "Поле стоит на сцене не больше одного раза";
/** The tip of a link to a part of the editor not built yet (decision Э2-9). */

/**
 * «Вырезать», «Копировать», «Вставить», «Дублировать».
 *
 * @param s - The state.
 * @param rename - With «Переименовать» F2, as the tree rows have it.
 * @returns The entries.
 */
function clipboardItems(s: CanvasMenuState, rename = false, once = false): Entries {
  return [
    item("cut", "Вырезать", "scissors"),
    item("copy", "Копировать", "copy"),
    item("paste", "Вставить", "clipboard-paste", { disabled: !s.canPaste }),
    item("duplicate", "Дублировать", "copy-plus", { disabled: once ? ONCE_TIP : false }),
    ...(rename ? [item("rename", "Переименовать", "pencil")] : []),
  ];
}

/**
 * The four layer commands of an element (decision 120).
 *
 * @param scene - The scene.
 * @param element - The element.
 * @returns The entries.
 */
export function layerItems(scene: Scene, element: string): Entries {
  const m = layerMoves(scene, element);
  const shot = isSceneShot(scene, element);
  const up = shot ? SHOT_TIP : TOP_TIP;
  const down = shot ? SHOT_TIP : BOTTOM_TIP;
  return [
    item("layerFront", "На передний план", "bring-to-front", { disabled: m.front ? false : up }),
    item("layerForward", "Переместить вперёд", "arrow-up", { disabled: m.forward ? false : up }),
    item("layerBackward", "Переместить назад", "arrow-down", { disabled: m.backward ? false : down }),
    item("layerBack", "На задний план", "send-to-back", { disabled: m.back ? false : down }),
  ];
}

/**
 * Whether an object of a scene is hidden at first.
 *
 * @param scene - The scene.
 * @param r - The object.
 * @returns Its `hidden`.
 */
export function hiddenOf(scene: Scene, r: ObjectRef): boolean | undefined {
  switch (r.kind) {
    case "zone": return scene.zones?.find((z) => z.id === r.id)?.hidden;
    case "field": return scene.fields?.find((p) => p.field === r.id)?.hidden;
    case "console": return scene.consoles?.find((c) => c.console === r.id)?.hidden;
    default: return scene.elements?.find((e) => e.id === r.id)?.hidden;
  }
}

/**
 * The element an object of a scene belongs to, `""` for the scene itself.
 *
 * @param scene - The scene.
 * @param r - A zone, a field place or a console place.
 * @returns The element id or `""`.
 */
export function ownerOf(scene: Scene, r: ObjectRef): string {
  switch (r.kind) {
    case "field": return scene.fields?.find((p) => p.field === r.id)?.element ?? "";
    case "console": return scene.consoles?.find((c) => c.console === r.id)?.element ?? "";
    case "zone": return scene.zones?.find((z) => z.id === r.id)?.element ?? "";
    default: return "";
  }
}

/**
 * «Скрыто» as a check box: checked when every object is hidden.
 *
 * @param scene - The scene.
 * @param refs - The objects.
 * @returns The entry.
 */
function hiddenItem(scene: Scene, refs: readonly ObjectRef[]): MenuEntry {
  const hidden = refs.every((r) => hiddenOf(scene, r) === true);
  return item("toggleHidden", "Скрыто", undefined, { checked: hidden });
}

/**
 * «Привязать к элементу ▸»: «Сцене» and every element over the screenshot, the present one checked (decision 58).
 *
 * @param scene - The scene.
 * @param refs - The zones, field places and console places.
 * @returns The entry.
 */
export function bindItem(scene: Scene, refs: readonly ObjectRef[]): MenuEntry {
  const owners = new Set(refs.map((r) => ownerOf(scene, r)));
  const one = owners.size === 1 ? [...owners][0] : null;
  const els = (scene.elements ?? []).filter((e) => !isSceneShot(scene, e.id));
  return item("bindElement", "Привязать к элементу", "link", {
    submenu: true,
    children: [
      item("bindElement", "Сцене", undefined, { arg: "", checked: one === "" }),
      ...els.map((e) => item("bindElement", e.id, undefined, { arg: e.id, checked: one === e.id })),
    ],
  });
}

/**
 * «Заменить изображение ▸»: from a file, from the gallery, from the clipboard (12.11).
 *
 * @returns The entry.
 */
export function replaceItem(): MenuEntry {
  return item("replaceFile", "Заменить изображение", "replace", {
    submenu: true,
    children: [
      item("replaceFile", "Из файла…", "upload"),
      item("replaceGallery", "Из галереи…", "images"),
      item("replaceClipboard", "Из буфера обмена", "clipboard-paste"),
    ],
  });
}

/**
 * The menu of the selected objects of a scene: one zone (4.12), one element (4.15), or several — then only the items
 * they share.
 *
 * @param scene - The scene.
 * @param refs - The objects, at least one.
 * @param s - The state.
 * @returns The entries.
 */
export function objectMenu(scene: Scene, refs: readonly ObjectRef[], s: CanvasMenuState): Entries {
  const zones = refs.every((r) => r.kind === "zone" || r.kind === "field" || r.kind === "console");
  const once = refs.some((r) => r.kind === "field" || r.kind === "console");
  const one = refs.length === 1 ? refs[0] : null;
  const del = item("delete", "Удалить", "trash-2", { danger: true });
  if (one?.kind === "field") return fieldPlaceMenu(scene, one.id, s);
  // A console place (card 17.15): its logic lives in the description and the graph; the place itself is not copied.
  if (one?.kind === "console") {
    return [
      item("openConsoleDef", "Открыть описание", "arrow-right"),
      item("openConsoleGraph", "Открыть граф", "workflow"), DIV,
      hiddenItem(scene, refs), bindItem(scene, refs), DIV,
      item("delete", "Убрать со сцены", "trash-2", { danger: true }),
    ];
  }
  if (one?.kind === "element") {
    return [
      ...clipboardItems(s), DIV,
      ...layerItems(scene, one.id), DIV,
      hiddenItem(scene, refs), replaceItem(), DIV,
      del,
    ];
  }
  return [
    ...clipboardItems(s, false, once), DIV,
    hiddenItem(scene, refs),
    ...(zones ? [bindItem(scene, refs)] : []), DIV,
    ...(one ? [item("reactions", "Реакции…", "zap"), DIV] : []),
    del,
  ];
}

/**
 * The menu of a side of the selected polygon (4.14): «Добавить вершину» at the point of the click, then the menu of
 * the zone.
 *
 * @param scene - The scene.
 * @param zone - The zone.
 * @param s - The state.
 * @returns The entries.
 */
export function edgeMenu(scene: Scene, zone: string, s: CanvasMenuState): Entries {
  return [item("addVertex", "Добавить вершину", "plus"), DIV, ...objectMenu(scene, [{ kind: "zone", id: zone }], s)];
}

/**
 * The menu of a vertex (4.10): «Удалить вершину», disabled at three vertices (4.9).
 *
 * @param vertices - How many vertices the polygon has.
 * @returns The entries.
 */
export function vertexMenu(vertices: number): Entries {
  return [item("removeVertex", "Удалить вершину", "trash-2", {
    danger: true,
    shortcut: "Delete",
    disabled: vertices > MIN_VERTICES ? false : "У зоны не может быть меньше трёх вершин",
  })];
}

/**
 * «Элемент ▸» and «Зона ▸» of «Вставка» (3.9) and of the empty place (4.13).
 *
 * @returns The two entries.
 */
export function insertObjectItems(): MenuEntry[] {
  return [
    item("insertElement", "Элемент", "image", {
      submenu: true,
      children: [
        item("insertElementFile", "Из файла…", "upload"),
        item("insertElementGallery", "Из галереи…", "images"),
        item("insertElementClipboard", "Из буфера обмена", "clipboard-paste"),
      ],
    }),
    item("insertZone", "Зона", "square-dashed", {
      submenu: true,
      children: [
        item("insertZoneRect", "Прямоугольник", "square"),
        item("insertZoneEllipse", "Эллипс", "circle"),
        item("insertZonePolygon", "Многоугольник", "pentagon"),
      ],
    }),
  ];
}

/**
 * The menu of the empty place of the canvas (4.13).
 *
 * @param s - The state.
 * @returns The entries.
 */
export function emptyMenu(s: CanvasMenuState): Entries {
  const later = true;
  return [
    item("paste", "Вставить", "clipboard-paste", { disabled: !s.canPaste }),
    item("insertElement", "Вставка", "plus", {
      submenu: true,
      children: [
        ...insertObjectItems(),
        item("insertFieldPlace", "Поле на сцене…", "rectangle-ellipsis"),
        item("insertKey", "Сочетание клавиш", "keyboard"),
        { ...item("insertMenu", "Меню", "square-menu", { submenu: true, disabled: !s.menuItems?.length }), children: s.menuItems ?? [] },
      ],
    }),
    DIV,
    item("selectAll", "Выделить всё на сцене", "square-dashed-mouse-pointer"),
    DIV,
    item("runFromScene", "Тестовый прогон с этой сцены", "square-play", { disabled: s.runHint ?? false }),
    item("fitWindow", "Вписать в окно", "scan"),
  ];
}

/**
 * «…» of a zone row (3.13).
 *
 * @param scene - The scene.
 * @param zone - The zone.
 * @param s - The state.
 * @returns The entries.
 */
export function zoneRowMenu(scene: Scene, zone: string, s: CanvasMenuState): Entries {
  const list = scene.zones ?? [];
  const at = list.findIndex((z) => z.id === zone);
  const refs: ObjectRef[] = [{ kind: "zone", id: zone }];
  return [
    ...clipboardItems(s, true), DIV,
    item("moveUp", "Переместить вверх", "arrow-up", { disabled: at <= 0 }),
    item("moveDown", "Переместить вниз", "arrow-down", { disabled: at < 0 || at >= list.length - 1 }),
    DIV,
    hiddenItem(scene, refs), bindItem(scene, refs), DIV,
    item("reactions", "Реакции…", "zap"), DIV,
    item("delete", "Удалить", "trash-2", { danger: true }),
  ];
}

/**
 * «…» of a field place row and the menu of a field place on the canvas (3.15): the place, not the field of the
 * scenario (decision 100). The field stands on a scene once, so there is nothing to duplicate; removing the place
 * keeps the field.
 *
 * @param scene - The scene.
 * @param field - The field id.
 * @param s - The state.
 * @returns The entries.
 */
export function fieldPlaceMenu(scene: Scene, field: string, s: CanvasMenuState): Entries {
  const refs: ObjectRef[] = [{ kind: "field", id: field }];
  return [
    ...clipboardItems(s, false, true), DIV,
    hiddenItem(scene, refs), bindItem(scene, refs), DIV,
    item("reactions", "Реакции на ввод…", "zap"),
    item("openFieldDef", "Открыть поле сценария", "rectangle-ellipsis"), DIV,
    item("delete", "Убрать со сцены", "trash-2", { danger: true }),
  ];
}

/** A field of the scenario in the field pick. */
export interface PickField {
  id: string;
  title: string;
  /** It already stands on the scene (decision 100). */
  placed: boolean;
}

/**
 * The field pick (card 5.8): the fields of the scenario — those already on the scene unavailable, «уже на сцене» —
 * then «Новое поле ▸ Текст, Флажок, Выбор».
 *
 * @param fields - The fields of the scenario.
 * @returns The entries.
 */
export function fieldPickMenu(fields: readonly PickField[]): Entries {
  return [
    ...fields.map((f) => item("pickField", f.title, undefined, { arg: f.id, disabled: f.placed, meta: f.placed ? "уже на сцене" : undefined })),
    ...(fields.length ? [DIV] : []),
    item("pickNewField", "Новое поле", "plus", {
      submenu: true,
      children: [
        item("pickNewField", "Текст", "text-cursor-input", { arg: "text" }),
        item("pickNewField", "Флажок", "square-check", { arg: "check" }),
        item("pickNewField", "Выбор", "circle-dot", { arg: "choice" }),
      ],
    }),
  ];
}

/**
 * «…» of an element row (3.14). The screenshot of the scene can be neither raised nor deleted.
 *
 * @param scene - The scene.
 * @param element - The element.
 * @param s - The state.
 * @returns The entries.
 */
export function elementRowMenu(scene: Scene, element: string, s: CanvasMenuState): Entries {
  const shot = isSceneShot(scene, element);
  const el = scene.elements?.find((e) => e.id === element);
  return [
    ...clipboardItems(s, true), DIV,
    ...layerItems(scene, element), DIV,
    hiddenItem(scene, [{ kind: "element", id: element }]),
    item("toggleShadow", "Тень", undefined, { checked: el?.shadow === true }),
    replaceItem(), DIV,
    item("delete", "Удалить", "trash-2", { danger: true, disabled: shot ? SHOT_TIP : false }),
  ];
}

/**
 * The Russian form of a count: «1 зона», «2 зоны», «5 зон».
 *
 * @param n - The count.
 * @param forms - The forms for 1, 2–4 and 5 and more.
 * @returns The count with its word.
 */
export function counted(n: number, forms: [string, string, string]): string {
  const m10 = n % 10;
  const m100 = n % 100;
  const form = m10 === 1 && m100 !== 11 ? forms[0] : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? forms[1] : forms[2];
  return `${n} ${form}`;
}

/**
 * Names in quotes joined as a Russian list: «Да» и «Нет»; «А», «Б» и «В».
 *
 * @param names - The names.
 * @returns The list.
 */
export function quotedList(names: readonly string[]): string {
  const q = names.map((n) => `«${n}»`);
  return q.length <= 1 ? q.join("") : `${q.slice(0, -1).join(", ")} и ${q[q.length - 1]}`;
}

/**
 * Why a copy of a field place is not pasted (card 5.4, decision 100).
 *
 * @param titles - Titles of the fields already on the scene.
 * @returns The message.
 */
export function placeRefusalText(titles: readonly string[]): string {
  return titles.length === 1
    ? `Поле ${quotedList(titles)} уже стоит на этой сцене: поле стоит на сцене не больше одного раза`
    : `Поля ${quotedList(titles)} уже стоят на этой сцене: поле стоит на сцене не больше одного раза`;
}

/**
 * The text of the dialog «Удалить элемент …?» (card 4.11): what goes with the element.
 *
 * @param zones - Titles of the zones bound to it.
 * @param fields - Titles of the field places bound to it.
 * @returns The text.
 */
export function elementDeleteText(zones: readonly string[], fields: readonly string[]): string {
  const z = zones.length ? `${counted(zones.length, ["зона", "зоны", "зон"])}: ${quotedList(zones)}` : "";
  const f = fields.length ? `${counted(fields.length, ["место поля", "места полей", "мест полей"])}: ${quotedList(fields)}` : "";
  const what = z && f ? `${z}, и ${f}` : z || f;
  const none = !zones.length ? " Зон у элемента нет." : !fields.length ? " Мест полей у элемента нет." : "";
  return `Вместе с элементом удалятся привязанные к нему ${what}.${none} Действие отменяется Ctrl+Z.`;
}
