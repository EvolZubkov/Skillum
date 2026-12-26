/**
 * @module features/sim-editor/tree/tree-model
 * @description The rows of the «Структура» tree (subsection 5.3; decisions 40, 101, 105, 113): the
 * scenario root with its sections — «Поля», «Операции», «Меню», «Цель», «Вид информационной системы»,
 * «Устройства», «Маршруты», «Сцены» — and in «Сцены» the stages, when there are some, the folder of each
 * device and its scenes. A pure model: the tree component draws it, the window moves the selection
 * over its visible rows. A scene holds «Элементы» — the layers, the top one first, the screenshot locked at the
 * bottom, each element with the zones bound to it (decision 58) — and «Действия» with its free «Зоны» (cards 3.13,
 * 3.14, 4.6, 4.15); fields, keys and the rest of a scene come with stage Э4.
 *
 * Stage К2 (cards 17.1, 17.11, 17.15): «Поля» hold the fields placed on some scene, «Атрибуты системы» after them the
 * fields placed nowhere (the owner, 2026-12-22: strictly by place — a new field stands there until it is put on a
 * scene), then «Консоли» — each console with its «Режимы» and «Команды», the subcommands under their command. A scene
 * holds its console places in «Консоли» beside «Поля».
 */
import type { ConsoleDef, FieldDef, FieldPlacement, Scenario, Scene, SceneElement, Variant } from "@shared/sim/contract";
import { focusOrder } from "@shared/sim/focus";
import { isShortScroll } from "@shared/sim/scroll";
import { selectionKey, type Selection } from "../document/selection";
import { goalCheckName } from "../document/goal";
import { shotMismatch } from "../document/devices";
import { isAttribute } from "../document/consoles";

/** What «+» on a selected row does (decision 40). */
export type TreeAdd =
  /** Adds a scene to the device of the row. */
  | "scene"
  /** Opens the menu of the types a scene holds. */
  | "sceneMenu"
  /** Opens the menu of the kinds of a new field of the scenario (plan Э4, task 2). */
  | "fieldMenu"
  /** Opens the menu of the types of a new system attribute (stage К2, card 17.11). */
  | "attributeMenu"
  /** Adds a branch with a condition to an event of the «Реакции» tab (decision 31). */
  | "case"
  /** Adds «Новая операция» and selects it (plan Э4, task 6). */
  | "operation"
  /** Adds a goal check with a first condition and selects it (plan Э4, task 6). */
  | "goalCheck"
  /** Adds an empty route to the device of the row (card 10.2). */
  | "route"
  /** Opens «В устройство: …» of a new route, or adds it to the only device (card 10.2, decision 113). */
  | "routeMenu"
  /** Opens the presets of a new device (plan Э7, task 6, card 9.2). */
  | "deviceMenu"
  /** Opens the menu of the kinds of a new menu description (plan Э7, task 5). */
  | "menuDef"
  /** Adds a console with one start mode and selects it (stage К2, card 17.1). */
  | "console"
  /** Adds a mode to the console of the row (card 17.6). */
  | "consoleMode"
  /** Adds a command to the dictionary of the console of the row, a subcommand on a command row (cards 17.2, 17.4). */
  | "consoleCommand"
  /** Adds an object of a later stage: stands in place, disabled. */
  | "later";

/** Why «+» of «Цель» is unavailable in a scenario without fields and operations (card 8.17). */
export const GOAL_ADD_OFF = "Сначала добавьте поле или операцию: условию проверки нужно, что проверять";

/** A row of the tree. */
export interface TreeItem {
  key: string;
  sel: Selection;
  label: string;
  /** A lucide icon name. */
  icon?: string;
  /** What the icon says, for a row whose icon carries meaning: the axis of a scrolling element (step 10). */
  iconTip?: string;
  /** The media-library address of a thumbnail. */
  thumb?: string;
  meta?: string;
  /** The start scene of its device: the `circle-play` mark. */
  start?: boolean;
  /** A muted placeholder row: «Сцен пока нет». */
  placeholder?: boolean;
  add?: TreeAdd;
  /** «+» stands disabled with this tip: what to do first (card 8.17). */
  addOff?: string;
  /** The label is an id, set in a monospace face. */
  mono?: boolean;
  /** The eye of «Скрыто»: `true` — hidden (decision 75). */
  hidden?: boolean;
  /** The screenshot of a scene: a lock instead of the eye, always the bottom layer. */
  locked?: boolean;
  /** The row has a «…» menu of its own. */
  menu?: boolean;
  /**
   * The row is the frame of a menu item: it selects its place or level, and its own menu names the item (card 3.24).
   * `level` — the item opening the level, the menu id for the root of a context menu, absent on a bar's screenshot.
   */
  frame?: { level?: string; item: string };
  /** The colour of the icon: a route's colour on the map (owner, 2026-10-18). */
  iconColor?: string;
  /** A warning mark with this tip: a screenshot of another size (card 9.6). */
  warn?: string;
  /** The sign «Заготовка из записи»: an object an import left for the author to check (card 19.49). */
  draft?: boolean;
  /** The row can be dragged: a scene to another place, a device to another priority (cards 3.5, 9.2). */
  drag?: boolean;
  /** A field place the participant edits: the `user-pen` mark (card 3.15). */
  editable?: boolean;
  /** A muted row: an event of the «Реакции» tab without reactions (card 6.1). */
  muted?: boolean;
  /** A branch of an event in the «Реакции» tab: the condition, then «→» and its reactions (card 6.2). */
  rx?: { mark?: { icon: string; tip: string }; cond?: string; acts: string[] };
  /** Open unless the author folded it: the branches inside a scene, an element with its zones. */
  open?: boolean;
  children?: TreeItem[];
}

/**
 * The icon of a field by its kind; a choice shown as a list has its own.
 *
 * @param s - The scenario.
 * @param f - The field.
 * @returns A lucide icon name.
 */
function fieldIcon(s: Scenario, f: FieldDef): string {
  const asList = s.variants.some((v) => v.scenes.some((sc) => (sc.fields ?? []).some((p) => p.field === f.id && p.view === "list")));
  if (asList) return "list-chevrons-up-down";
  return f.kind === "choice" ? "circle-dot" : f.kind === "check" ? "square-check" : "text-cursor-input";
}

/**
 * The icon of a field place: a choice shown as a list has its own.
 *
 * @param f - The field.
 * @param view - The view of the place.
 * @returns A lucide icon name.
 */
function placeIcon(f: FieldDef, view: FieldPlacement["view"]): string {
  if (f.kind === "choice" && view === "list") return "list-chevrons-up-down";
  return f.kind === "choice" ? "circle-dot" : f.kind === "check" ? "square-check" : "text-cursor-input";
}

/**
 * Operations some goal check names.
 *
 * @param s - The scenario.
 * @returns Operation ids.
 */
function goalOperations(s: Scenario): Set<string> {
  const out = new Set<string>();
  const visit = (w: unknown) => {
    if (!w || typeof w !== "object") return;
    if (Array.isArray(w)) return w.forEach(visit);
    const o = w as Record<string, unknown>;
    if (typeof o.operation === "string") out.add(o.operation);
    Object.values(o).forEach(visit);
  };
  for (const c of s.goal?.checks ?? []) visit(c.when);
  return out;
}

/**
 * The thumbnail of a scene: the image of its first element, the screenshot.
 *
 * @param s - The scenario.
 * @param sc - The scene.
 * @returns The address, if any.
 */
export function thumbOf(s: Scenario, sc: Scene): string | undefined {
  const first = sc.elements?.[0];
  return first ? s.media.find((m) => m.id === first.media)?.file : undefined;
}

/**
 * The rows inside a scene: «Элементы» top layer first, each with the zones bound to it, «Поля», and «Действия» with
 * «Зоны» — the zones bound to no element of the scene — and «Сочетания клавиш» (card 7.1).
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param sc - The scene.
 * @returns The rows.
 */
function sceneChildren(s: Scenario, v: Variant, sc: Scene): TreeItem[] {
  const own: Selection = { kind: "scene", device: v.id, scene: sc.id };
  const at = selectionKey(own);
  const elements = sc.elements ?? [];
  const zones = sc.zones ?? [];
  const ids = new Set(elements.map((e) => e.id));
  const zoneRow = (z: (typeof zones)[number]): TreeItem => {
    const sel: Selection = { kind: "zone", device: v.id, scene: sc.id, zone: z.id };
    return { key: selectionKey(sel), sel, label: z.title ?? z.id, icon: "mouse-pointer-click", hidden: z.hidden === true, menu: true };
  };
  const lib = new Map(s.media.map((m) => [m.id, m]));
  const elRows = elements.map((e, i): TreeItem => {
    const sel: Selection = { kind: "element", device: v.id, scene: sc.id, element: e.id };
    // A scrolling element (step 10) carries the sign of its axis instead of a thumbnail; its zones inside lie under it.
    // With nothing to scroll (card 18.3) it keeps the thumbnail of its only tile, as a plain element.
    const bound = zones.filter((z) => z.element === e.id || z.in === e.id).map(zoneRow);
    const short = isShortScroll(e, lib);
    const scroll = e.scroll !== undefined && !short ? (e.scroll === "y" ? "прокрутка по вертикали" : "прокрутка по горизонтали") : undefined;
    const picture = short ? e.tiles![0] : e.media;
    return {
      key: selectionKey(sel), sel, label: e.id, mono: true,
      ...(scroll ? { icon: e.scroll === "y" ? "arrow-down-up" : "arrow-left-right", iconTip: `${e.id} · ${scroll}` } : { thumb: picture !== undefined ? lib.get(picture)?.file : undefined }),
      meta: bound.length ? `зон ${bound.length}` : undefined, menu: true,
      ...(i === 0 ? { locked: true } : { hidden: e.hidden === true }),
      ...(bound.length ? { children: bound, open: true } : {}),
    };
  }).reverse();
  const out: TreeItem[] = [{ key: `${at}|elements`, sel: own, label: "Элементы", meta: String(elements.length), open: true, children: elRows }];
  // The places of consoles on the scene (card 17.15): beside «Поля», the eye of «Скрыто», the mark of «Принимает ввод».
  const consoleRows = (sc.consoles ?? []).map((pl): TreeItem => {
    const sel: Selection = { kind: "consolePlace", device: v.id, scene: sc.id, console: pl.console };
    return {
      key: selectionKey(sel), sel, label: s.consoles?.find((c) => c.id === pl.console)?.title ?? pl.console, icon: CONSOLE_ICON,
      hidden: pl.hidden === true, menu: true, ...(pl.editable !== false ? { editable: true } : {}),
    };
  });
  // The places of fields on the scene (decision Э4-7, card 3.15): the field's title and icon, the eye of «Скрыто».
  const places = sc.fields ?? [];
  if (places.length) {
    const rows = places.map((pl): TreeItem => {
      const sel: Selection = { kind: "fieldPlace", device: v.id, scene: sc.id, field: pl.field };
      const def = s.fields?.find((f) => f.id === pl.field);
      return {
        key: selectionKey(sel), sel, label: def?.title ?? pl.field, icon: def ? placeIcon(def, pl.view) : "text-cursor-input",
        hidden: pl.hidden === true, menu: true, ...(pl.editable !== false && def?.fill !== "effect" ? { editable: true } : {}),
      };
    });
    out.push({ key: `${at}|fields`, sel: own, label: "Поля", meta: String(places.length), open: true, children: rows });
  }
  if (consoleRows.length) out.push({ key: `${at}|consoles`, sel: own, label: "Консоли", meta: String(consoleRows.length), open: true, children: consoleRows });
  const free = zones.filter((z) => !(z.in !== undefined && ids.has(z.in)) && (!z.element || !ids.has(z.element))).map(zoneRow);
  // Key bindings of the scene (card 7.1): the combination is the row.
  const keys = (sc.keys ?? []).map((k): TreeItem => {
    const sel: Selection = { kind: "key", device: v.id, scene: sc.id, key: k.id };
    return { key: selectionKey(sel), sel, label: k.keys, icon: "keyboard", menu: true };
  });
  if (free.length || keys.length) {
    const actions: TreeItem[] = [];
    if (free.length) actions.push({ key: `${at}|zones`, sel: own, label: "Зоны", meta: String(zones.length), open: true, children: free });
    if (keys.length) actions.push({ key: `${at}|keys`, sel: own, label: "Сочетания клавиш", meta: String(keys.length), open: true, children: keys });
    out.push({ key: `${at}|actions`, sel: own, label: "Действия", meta: String(zones.length + keys.length), open: true, children: actions });
  }
  const menuRows = menuPlaceRows(s, v, sc);
  if (menuRows.length) out.push({ key: `${at}|menus`, sel: own, label: "Меню", icon: "square-menu", meta: String(menuRows.length), open: true, children: menuRows });
  // «Навигация клавиатурой» › «Порядок обхода» (card 7.2): how Tab walks the scene.
  const order: Selection = { kind: "focusOrder", device: v.id, scene: sc.id };
  const n = focusOrder(sc).length;
  out.push({
    key: `${at}|nav`, sel: own, label: "Навигация клавиатурой", open: false,
    children: [{ key: selectionKey(order), sel: order, label: "Порядок обхода", icon: "list-ordered", meta: n ? String(n) : "—" }],
  });
  return out;
}

/** The icon of a console, its description and its places (stage К2). */
export const CONSOLE_ICON = "square-terminal";

/**
 * A template text as the run starts: `{{<field>}}` takes the field's initial value, an unknown one stays as it is.
 *
 * @param s - The scenario.
 * @param text - The template.
 * @returns The text.
 */
export function promptPreview(s: Scenario, text: string): string {
  return text.replace(/\{\{([^{}]+)\}\}/g, (all, id: string) => {
    const v = s.fields?.find((f) => f.id === id)?.initial;
    return typeof v === "string" ? v : all;
  });
}

/**
 * The initial value of an attribute as the tree shows it (card 17.11): «= router», «= нет»; nothing when it has none.
 *
 * @param f - The field.
 * @returns The meta.
 */
function initialMeta(f: FieldDef): string | undefined {
  if (f.kind === "check") return `= ${f.initial === true ? "да" : "нет"}`;
  if (f.initial === undefined || f.initial === "") return undefined;
  if (f.kind === "choice") return `= ${f.options?.find((o) => o.value === f.initial)?.label ?? String(f.initial)}`;
  return `= ${String(f.initial)}`;
}

/**
 * A count after a noun, as the wireframe of the tree writes them: «режим 1», «режимов 4».
 *
 * @param one - The noun for one.
 * @param many - The noun for the rest.
 * @param n - The count.
 * @returns The meta.
 */
const counted = (one: string, many: string, n: number) => `${n === 1 ? one : many} ${n}`;

/**
 * The row of a console (cards 17.1–17.6): «Режимы» with the start mode marked and the prompt of each, «Команды» with
 * the subcommands under their command.
 *
 * @param s - The scenario.
 * @param c - The console.
 * @returns The row.
 */
function consoleRow(s: Scenario, c: ConsoleDef): TreeItem {
  // «Режимы» and «Команды» are rows of their own: selected, they carry «+» (decision 40).
  const group = (gs: Selection, label: string, icon: string, n: number, add: TreeAdd, children: TreeItem[]): TreeItem =>
    ({ key: selectionKey(gs), sel: gs, label, icon, meta: String(n), add, children });
  const sel: Selection = { kind: "console", console: c.id };
  const at = selectionKey(sel);
  const modes = c.modes.map((m): TreeItem => {
    const ms: Selection = { kind: "console", console: c.id, mode: m.id };
    const prompt = m.prompt ?? c.prompt;
    // The start mode is told by its icon, as in the wireframe (card 17.1).
    return { key: selectionKey(ms), sel: ms, label: m.title, icon: m.start ? "circle-play" : "circle-dot", menu: true, ...(prompt ? { meta: promptPreview(s, prompt) } : {}) };
  });
  const command = (path: string, name: string, pattern: boolean, sub?: TreeItem[]): TreeItem => {
    const cs: Selection = { kind: "consoleCommand", console: c.id, command: path };
    const top = !path.includes("/");
    return {
      key: selectionKey(cs), sel: cs, label: name, mono: true, icon: pattern ? "regex" : "terminal", menu: true,
      // A subcommand goes under a command of words: a command parsed by a regular expression has none (card 17.5).
      ...(top && !pattern ? { add: "consoleCommand" as TreeAdd } : {}),
      ...(sub?.length ? { meta: counted("подкоманда", "подкоманд", sub.length), children: sub } : {}),
    };
  };
  const commands = (c.commands ?? []).map((x) => command(
    x.id, x.name, x.pattern !== undefined,
    (x.sub ?? []).map((y) => command(`${x.id}/${y.id}`, y.name, y.pattern !== undefined)),
  ));
  return {
    key: at, sel, label: c.title ?? c.id, icon: CONSOLE_ICON, meta: counted("режим", "режимов", c.modes.length), menu: true,
    children: [
      group({ kind: "section", section: "consoleModes", console: c.id }, "Режимы", "workflow", c.modes.length, "consoleMode", modes),
      group({ kind: "section", section: "consoleCommands", console: c.id }, "Команды", "book-open", commands.length, "consoleCommand", commands),
    ],
  };
}

/** The icon of a menu description by its kind (card 7.7). */
export const MENU_ICON: Record<"bar" | "drop" | "context", string> = { bar: "panel-top", drop: "square-menu", context: "square-mouse-pointer" };

/**
 * The places of menus on a scene (cards 7.3, 7.4, 7.8): a place with the frames of its items, and after it every
 * expanded level it holds — the picture of the level with the frames of its items, as an element holds its zones.
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param sc - The scene.
 * @returns The rows of the scene's «Меню».
 */
function menuPlaceRows(s: Scenario, v: Variant, sc: Scene): TreeItem[] {
  const out: TreeItem[] = [];
  const title = (id: string) => s.menus?.find((m) => m.id === id)?.title ?? id;
  const itemTitle = (id: string) => s.menus?.flatMap((m) => m.items).find((it) => it.id === id)?.title ?? id;
  for (const p of sc.menus ?? []) {
    const def = s.menus?.find((m) => m.id === p.menu);
    const sel: Selection = { kind: "menuPlace", device: v.id, scene: sc.id, menu: p.menu };
    const at = selectionKey(sel);
    const frames = (list: { item: string }[], key: string, own: Selection, level?: string): TreeItem[] =>
      list.map((f) => ({ key: `${key}|${f.item}`, sel: own, label: itemTitle(f.item), icon: "square-dashed-mouse-pointer", menu: true, frame: { level, item: f.item } }));
    const picture = (media: string, list: { item: string }[], key: string, own: Selection, level: string): TreeItem => ({
      key: `${key}|pic`, sel: own, label: media, mono: true, thumb: s.media.find((m) => m.id === media)?.file, open: true, children: frames(list, key, own, level),
    });
    if (def?.kind === "context") {
      const root = p.levels?.find((l) => l.item === p.menu);
      const on = p.on?.[0];
      out.push({
        key: at, sel, label: `${title(p.menu)}${on ? ` · на «${contextObjectTitle(s, sc, on)}»` : ""}`, icon: MENU_ICON.context, menu: true,
        ...(root ? { children: [picture(root.media, root.items, at, sel, p.menu)], open: true } : {}),
      });
    } else {
      out.push({
        key: at, sel, label: title(p.menu), icon: MENU_ICON[def?.kind ?? "bar"], meta: `рамок ${(p.items ?? []).length}`, menu: true,
        children: frames(p.items ?? [], at, sel),
      });
    }
    for (const l of p.levels ?? []) {
      if (l.item === p.menu) continue;
      const lsel: Selection = { kind: "menuLevel", device: v.id, scene: sc.id, menu: p.menu, level: l.item };
      const sub = s.menus?.flatMap((m) => m.items).find((it) => it.id === l.item)?.submenu;
      out.push({
        key: selectionKey(lsel), sel: lsel, label: `${sub ? title(sub) : itemTitle(l.item)} · уровень 1`, icon: MENU_ICON.drop,
        open: true, menu: true, children: [picture(l.media, l.items, selectionKey(lsel), lsel, l.item)],
      });
    }
  }
  return out;
}

/**
 * The title of an object a context menu opens on: a zone, a field place, an element, or the whole scene.
 *
 * @param s - The scenario.
 * @param sc - The scene.
 * @param on - `zone:<id>`, `field:<field>`, `element:<id>` or `scene`.
 * @returns The title.
 */
export function contextObjectTitle(s: Scenario, sc: Scene, on: string): string {
  if (on === "scene") return "Вся сцена";
  const id = on.slice(on.indexOf(":") + 1);
  if (on.startsWith("zone:")) return sc.zones?.find((z) => z.id === id)?.title ?? id;
  if (on.startsWith("field:")) return s.fields?.find((f) => f.id === id)?.title ?? id;
  return id;
}

/**
 * The scrolling element a context menu object names, if it is one (decision 111): its menu acts on every row.
 *
 * @param sc - The scene.
 * @param on - The object.
 * @returns The element, or `undefined`.
 */
export function contextScroller(sc: Scene, on: string): SceneElement | undefined {
  if (!on.startsWith("element:")) return undefined;
  const e = (sc.elements ?? []).find((x) => x.id === on.slice(8));
  return e?.scroll !== undefined ? e : undefined;
}

/**
 * The label of an object a context menu opens on, as the chip and the canvas show it: a scrolling element is named
 * with «все строки» (card 18.10), anything else by {@link contextObjectTitle}.
 *
 * @param s - The scenario.
 * @param sc - The scene.
 * @param on - The object.
 * @returns The label.
 */
export function contextObjectLabel(s: Scenario, sc: Scene, on: string): string {
  const title = contextObjectTitle(s, sc, on);
  return contextScroller(sc, on) ? `${title} · все строки` : title;
}

/**
 * Scene rows of a device.
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param scenes - Its scenes in this folder.
 * @param stage - The stage of the folder, if any.
 * @returns The rows, or the placeholder.
 */
function sceneRows(s: Scenario, v: Variant, scenes: Scene[], stage?: string): TreeItem[] {
  if (!scenes.length) {
    const sel: Selection = stage === undefined ? { kind: "sceneFolder", device: v.id } : { kind: "sceneFolder", device: v.id, stage };
    return [{ key: `${selectionKey(sel)}|empty`, sel, label: "Сцен пока нет", placeholder: true }];
  }
  return scenes.map((sc) => {
    const sel: Selection = { kind: "scene", device: v.id, scene: sc.id };
    const zones = sc.zones?.length ?? 0;
    const shot = shotMismatch(s, v, sc);
    return {
      key: selectionKey(sel), sel, label: sc.title ?? sc.id, thumb: thumbOf(s, sc), meta: zones ? String(zones) : undefined,
      start: v.start === sc.id, add: "sceneMenu", menu: true, drag: true, children: sceneChildren(s, v, sc),
      ...(shot ? { warn: `Скриншот другого размера: нужен ${shot.need.w} × ${shot.need.h}` } : {}),
    };
  });
}

/** The categorical colours of routes in the order of the list (cards 10.1, 10.2). */
export const ROUTE_COLORS = ["var(--ou-cat-bti)", "var(--ou-cat-b2o)", "var(--ou-cat-b2c)", "var(--ou-cat-digital)", "var(--ou-cat-business)", "var(--ou-cat-leadership)"];

/**
 * The colour of the route at a place in its device's list.
 *
 * @param i - The index.
 * @returns A CSS colour.
 */
export const routeColor = (i: number) => ROUTE_COLORS[i % ROUTE_COLORS.length];

/**
 * Russian count of scenes for a folder: «сцен N».
 *
 * @param n - The count.
 * @returns The meta.
 */
const scenesMeta = (n: number) => `сцен ${n}`;

/**
 * The tree of a scenario.
 *
 * @param s - The scenario.
 * @returns The root row.
 */
export function buildTree(s: Scenario): TreeItem {
  const kids: TreeItem[] = [];
  const section = (section: Selection & { kind: "section" }, label: string, icon: string, meta: string | undefined, children: TreeItem[], add: TreeAdd | undefined): TreeItem =>
    ({ key: selectionKey(section), sel: section, label, icon, meta, children, add });

  const fields = s.fields ?? [];
  const fieldRow = (f: FieldDef, meta?: string): TreeItem => {
    const sel: Selection = { kind: "field", field: f.id };
    return { key: selectionKey(sel), sel, label: f.title ?? f.id, icon: fieldIcon(s, f), menu: true, ...(meta ? { meta } : {}) };
  };
  // A field placed nowhere is an attribute of the system (card 17.11; the owner, 2026-12-22: strictly by place).
  const attrs = fields.filter((f) => isAttribute(s, f.id));
  const placed = fields.filter((f) => !attrs.includes(f));
  kids.push(section({ kind: "section", section: "fields" }, "Поля", "text-cursor-input", String(placed.length), placed.map((f) => fieldRow(f)), "fieldMenu"));
  kids.push(section({ kind: "section", section: "attributes" }, "Атрибуты системы", "database", String(attrs.length),
    attrs.map((f) => fieldRow(f, initialMeta(f))), "attributeMenu"));
  const consoles = s.consoles ?? [];
  kids.push(section({ kind: "section", section: "consoles" }, "Консоли", CONSOLE_ICON, String(consoles.length), consoles.map((c) => consoleRow(s, c)), "console"));
  // Step П4б (decision П4б-13): «Операции» and «Цель» belong to any scenario.
  {
    const inGoal = goalOperations(s);
    const ops = s.operations ?? [];
    kids.push(section({ kind: "section", section: "operations" }, "Операции", "list-checks", String(ops.length),
      ops.map((o) => { const sel: Selection = { kind: "operation", operation: o.id }; return { key: selectionKey(sel), sel, label: o.title, icon: "list-checks", meta: inGoal.has(o.id) ? "в цели" : "не задействована", menu: true }; }),
      "operation"));
  }
  // Menu descriptions (decision 58, card 7.7): the scenario's, every scene places them.
  kids.push(section({ kind: "section", section: "menus" }, "Меню", "square-menu", String((s.menus ?? []).length),
    (s.menus ?? []).map((m) => {
      const sel: Selection = { kind: "menu", menu: m.id };
      return { key: selectionKey(sel), sel, label: m.title ?? m.id, icon: MENU_ICON[m.kind], meta: `пунктов ${m.items.length}`, menu: true };
    }),
    "menuDef"));
  {
    const checks = s.goal?.checks ?? [];
    const sel: Selection = { kind: "goal" };
    kids.push({
      key: selectionKey(sel), sel, label: "Цель", icon: "target", meta: `проверок ${checks.length}`,
      // A check needs a first condition: an operation or a field to name; until then «+» says so (card 8.17).
      add: "goalCheck",
      addOff: (s.operations ?? []).length || fields.length ? undefined : GOAL_ADD_OFF,
      children: checks.map((c, index) => {
        const cs: Selection = { kind: "goalCheck", index };
        return { key: selectionKey(cs), sel: cs, label: goalCheckName(s, c, index), icon: "circle-check", menu: true, meta: `${c.critical !== false ? "критичная · " : ""}вес ${c.weight ?? 1}` };
      }),
    });
  }
  { const sel: Selection = { kind: "look" }; kids.push({ key: selectionKey(sel), sel, label: "Вид информационной системы", icon: "palette", meta: s.look?.text?.font }); }
  kids.push(section({ kind: "section", section: "devices" }, "Устройства", "monitor-smartphone", String(s.variants.length),
    s.variants.map((v) => { const sel: Selection = { kind: "device", device: v.id }; return { key: selectionKey(sel), sel, label: v.title, icon: "monitor", meta: `${v.screen.w} × ${v.screen.h}`, menu: true, drag: s.variants.length > 1 }; }),
    "deviceMenu"));
  const routes = s.variants.reduce((n, v) => n + (v.routes?.length ?? 0), 0);
  // «Маршруты» stand once there are scenes to walk (card 10.27); a folder per device, one device included (decision 113).
  if (routes || s.variants.some((v) => v.scenes.length > 0)) {
    kids.push(section({ kind: "section", section: "routes" }, "Маршруты", "route", String(routes),
      s.variants.map((v) => {
        const sel: Selection = { kind: "section", section: "routes", device: v.id };
        return {
          key: selectionKey(sel), sel, label: v.title, icon: "monitor", meta: String(v.routes?.length ?? 0), add: "route" as TreeAdd,
          children: (v.routes ?? []).map((r, i) => {
            const rs: Selection = { kind: "route", device: v.id, route: r.id };
            return { key: selectionKey(rs), sel: rs, label: r.title, icon: "route", iconColor: routeColor(i), meta: `оценка ${String(r.rating).replace(".", ",")}`, menu: true };
          }),
        };
      }),
      "routeMenu"));
  }
  const stages = s.stages ?? [];
  const folder = (v: Variant, scenes: Scene[], stage?: string): TreeItem => {
    const sel: Selection = stage === undefined ? { kind: "sceneFolder", device: v.id } : { kind: "sceneFolder", device: v.id, stage };
    return { key: selectionKey(sel), sel, label: v.title, icon: "monitor", meta: scenesMeta(scenes.length), add: "scene", menu: true, children: sceneRows(s, v, scenes, stage) };
  };
  const sceneKids = stages.length
    ? stages.map((st) => {
      const sel: Selection = { kind: "stage", stage: st.id };
      const n = s.variants[0]?.scenes.filter((x) => x.stage === st.id).length ?? 0;
      return { key: selectionKey(sel), sel, label: st.title, icon: "layers", meta: scenesMeta(n), add: "scene" as TreeAdd, children: s.variants.map((v) => folder(v, v.scenes.filter((x) => x.stage === st.id), st.id)) };
    })
    : s.variants.map((v) => folder(v, v.scenes));
  const total = s.variants[0]?.scenes.length ?? 0;
  kids.push(section({ kind: "section", section: "scenes" }, "Сцены", "app-window",
    stages.length ? `сцен ${total} · этапов ${stages.length}` : String(total), sceneKids, "scene"));

  const root: Selection = { kind: "scenario" };
  return { key: selectionKey(root), sel: root, label: s.meta.title || "Сценарий", icon: "clipboard-list", children: kids };
}

/**
 * The tree with the sign «Заготовка из записи» on the rows of the given keys (plan of the recording import, task Р12).
 *
 * @param root - The tree.
 * @param keys - The selection keys of the marked rows (`../recording/marks`, `draftKeys`).
 * @returns The same tree when nothing is marked, else a copy with `draft` on those rows.
 */
export function markDrafts(root: TreeItem, keys: ReadonlySet<string>): TreeItem {
  if (!keys.size) return root;
  const walk = (it: TreeItem): TreeItem => {
    const children = it.children?.map(walk);
    const draft = !it.placeholder && keys.has(it.key);
    return draft || children ? { ...it, ...(children ? { children } : {}), ...(draft ? { draft: true } : {}) } : it;
  };
  return walk(root);
}

/**
 * The rows that are visible with the given folders open, top to bottom.
 *
 * @param root - The root row.
 * @param expanded - Keys of open rows.
 * @returns The visible rows, placeholders left out.
 */
export function visibleRows(root: TreeItem, expanded: ReadonlySet<string>): TreeItem[] {
  const out: TreeItem[] = [];
  const walk = (it: TreeItem) => {
    if (!it.placeholder) out.push(it);
    if (it.children?.length && expanded.has(it.key)) it.children.forEach(walk);
  };
  walk(root);
  return out;
}

/**
 * The keys of the rows above a row, root first.
 *
 * @param root - The root row.
 * @param key - The row.
 * @returns The ancestors, or an empty list when the row is not in the tree.
 */
export function ancestorsOf(root: TreeItem, key: string): string[] {
  const path: string[] = [];
  const walk = (it: TreeItem): boolean => {
    if (it.key === key) return true;
    path.push(it.key);
    for (const c of it.children ?? []) if (walk(c)) return true;
    path.pop();
    return false;
  };
  return walk(root) ? path : [];
}

/**
 * The row of a selection: its own key, or for a scene folder selected through its placeholder, the
 * folder.
 *
 * @param root - The root row.
 * @param sel - The selection.
 * @returns The row, if the tree shows it.
 */
export function rowOf(root: TreeItem, sel: Selection): TreeItem | null {
  const key = selectionKey(sel);
  let hit: TreeItem | null = null;
  const walk = (it: TreeItem) => {
    if (hit) return;
    if (it.key === key && !it.placeholder) { hit = it; return; }
    it.children?.forEach(walk);
  };
  walk(root);
  return hit;
}

/**
 * The keys open when the window starts: the root, «Сцены», its stages and device folders.
 *
 * @param root - The root row.
 * @returns The keys.
 */
export function defaultExpanded(root: TreeItem): string[] {
  const out = [root.key];
  const scenes = root.children?.find((c) => c.sel.kind === "section" && c.sel.section === "scenes");
  if (scenes) {
    out.push(scenes.key);
    for (const c of scenes.children ?? []) {
      out.push(c.key);
      for (const g of c.children ?? []) if (g.sel.kind === "sceneFolder" && g.children?.length) out.push(g.key);
    }
  }
  return out;
}

/**
 * The keys of the rows open by default (`open`): the window shows them open unless the author folded them.
 *
 * @param root - The root row.
 * @returns The keys.
 */
export function openByDefault(root: TreeItem): string[] {
  const out: string[] = [];
  const walk = (it: TreeItem) => {
    if (it.open) out.push(it.key);
    it.children?.forEach(walk);
  };
  walk(root);
  return out;
}
