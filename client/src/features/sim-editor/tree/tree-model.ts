/**
 * @module features/sim-editor/tree/tree-model
 * @description The rows of the «Структура» tree (subsection 5.3; decisions 40, 101, 105, 113): the
 * scenario root with its sections — «Поля», «Операции», «Меню», «Цель», «Вид информационной системы»,
 * «Устройства», «Маршруты», «Сцены» — and in «Сцены» the stages, when there are some, the folder of each
 * device and its scenes. A pure model: the tree component draws it, the window moves the selection
 * over its visible rows. A scene holds «Элементы» — the layers, the top one first, the screenshot locked at the
 * bottom, each element with the zones bound to it (decision 58) — and «Действия» with its free «Зоны» (cards 3.13,
 * 3.14, 4.6, 4.15); fields, keys and the rest of a scene come with stage Э4.
 */
import type { FieldDef, FieldPlacement, Scenario, Scene, Variant } from "@shared/sim/contract";
import { selectionKey, type Selection } from "../document/selection";
import { goalCheckName } from "../document/goal";

/** What «+» on a selected row does (decision 40). */
export type TreeAdd =
  /** Adds a scene to the device of the row. */
  | "scene"
  /** Opens the menu of the types a scene holds. */
  | "sceneMenu"
  /** Opens the menu of the kinds of a new field of the scenario (plan Э4, task 2). */
  | "fieldMenu"
  /** Adds a branch with a condition to an event of the «Реакции» tab (decision 31). */
  | "case"
  /** Adds «Новая операция» and selects it (plan Э4, task 6). */
  | "operation"
  /** Adds a goal check with a first condition and selects it (plan Э4, task 6). */
  | "goalCheck"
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
  const elRows = elements.map((e, i): TreeItem => {
    const sel: Selection = { kind: "element", device: v.id, scene: sc.id, element: e.id };
    const bound = zones.filter((z) => z.element === e.id).map(zoneRow);
    return {
      key: selectionKey(sel), sel, label: e.id, mono: true, thumb: s.media.find((m) => m.id === e.media)?.file,
      meta: bound.length ? `зон ${bound.length}` : undefined, menu: true,
      ...(i === 0 ? { locked: true } : { hidden: e.hidden === true }),
      ...(bound.length ? { children: bound, open: true } : {}),
    };
  }).reverse();
  const out: TreeItem[] = [{ key: `${at}|elements`, sel: own, label: "Элементы", meta: String(elements.length), open: true, children: elRows }];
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
  const free = zones.filter((z) => !z.element || !ids.has(z.element)).map(zoneRow);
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
  return out;
}

/**
 * Scene rows of a device.
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param scenes - Its scenes in this folder.
 * @returns The rows, or the placeholder.
 */
function sceneRows(s: Scenario, v: Variant, scenes: Scene[]): TreeItem[] {
  if (!scenes.length) {
    const sel: Selection = { kind: "sceneFolder", device: v.id };
    return [{ key: `${selectionKey(sel)}|empty`, sel, label: "Сцен пока нет", placeholder: true }];
  }
  return scenes.map((sc) => {
    const sel: Selection = { kind: "scene", device: v.id, scene: sc.id };
    const zones = sc.zones?.length ?? 0;
    return {
      key: selectionKey(sel), sel, label: sc.title ?? sc.id, thumb: thumbOf(s, sc), meta: zones ? String(zones) : undefined,
      start: v.start === sc.id, add: "sceneMenu", menu: true, children: sceneChildren(s, v, sc),
    };
  });
}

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
  const control = s.kind === "control";
  const kids: TreeItem[] = [];
  const section = (section: Selection & { kind: "section" }, label: string, icon: string, meta: string | undefined, children: TreeItem[], add: TreeAdd | undefined): TreeItem =>
    ({ key: selectionKey(section), sel: section, label, icon, meta, children, add });

  const fields = s.fields ?? [];
  kids.push(section({ kind: "section", section: "fields" }, "Поля", "text-cursor-input", String(fields.length),
    fields.map((f) => { const sel: Selection = { kind: "field", field: f.id }; return { key: selectionKey(sel), sel, label: f.title ?? f.id, icon: fieldIcon(s, f), menu: true }; }),
    "fieldMenu"));
  if (control) {
    const inGoal = goalOperations(s);
    const ops = s.operations ?? [];
    kids.push(section({ kind: "section", section: "operations" }, "Операции", "list-checks", String(ops.length),
      ops.map((o) => { const sel: Selection = { kind: "operation", operation: o.id }; return { key: selectionKey(sel), sel, label: o.title, icon: "list-checks", meta: inGoal.has(o.id) ? "в цели" : "не задействована", menu: true }; }),
      "operation"));
  }
  if ((s.menus ?? []).length) {
    kids.push(section({ kind: "section", section: "menus" }, "Меню", "square-menu", String(s.menus!.length), [], "later"));
  }
  if (control) {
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
    s.variants.map((v) => { const sel: Selection = { kind: "device", device: v.id }; return { key: selectionKey(sel), sel, label: v.title, icon: "monitor", meta: `${v.screen.w} × ${v.screen.h}` }; }),
    "later"));
  const routes = s.variants.reduce((n, v) => n + (v.routes?.length ?? 0), 0);
  if (routes) {
    kids.push(section({ kind: "section", section: "routes" }, "Маршруты", "route", String(routes),
      s.variants.map((v) => {
        const sel: Selection = { kind: "device", device: v.id };
        return {
          key: `routes|${selectionKey(sel)}`, sel, label: v.title, icon: "monitor", meta: String(v.routes?.length ?? 0),
          children: (v.routes ?? []).map((r) => { const rs: Selection = { kind: "route", device: v.id, route: r.id }; return { key: selectionKey(rs), sel: rs, label: r.title, icon: "route", meta: `оценка ${r.rating}` }; }),
        };
      }),
      "later"));
  }
  const stages = s.stages ?? [];
  const folder = (v: Variant, scenes: Scene[], stage?: string): TreeItem => {
    const sel: Selection = stage === undefined ? { kind: "sceneFolder", device: v.id } : { kind: "sceneFolder", device: v.id, stage };
    return { key: selectionKey(sel), sel, label: v.title, icon: "monitor", meta: scenesMeta(scenes.length), add: "scene", children: sceneRows(s, v, scenes) };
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
