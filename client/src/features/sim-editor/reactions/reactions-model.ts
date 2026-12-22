/**
 * @module features/sim-editor/reactions/reactions-model
 * @description What the «Реакции» tab reads from the document (plan Э4, task 4; decisions Э4-3, Э4-4; cards
 * 6.1–6.14). Pure functions: the key of an event in a selection, the titles of events and their sources, one-line
 * texts of reactions and conditions as the tree and the panel write them, the rows of the tab tree, the kinds of
 * condition rows and of reactions with their first values.
 *
 * The tree lists every event of a scene (decision 28 revised 2026-12-12): «Вход на сцену», then the groups «Зоны»,
 * «Клавиши», «Поля» with «N из M»; an event without reactions is a muted row «нет реакций». Under an event with
 * reactions stand its branches, two lines each — the condition, then «→» and what happens.
 */
import type {
  ConditionAtom, Effect, FieldDef, FieldValue, Reactions, Scenario, Scene, Term, Variant,
} from "@shared/sim/contract";
import type { AnswerRuleSet } from "@shared/answer-check";
import { ruleTitleOf } from "@shared/answer-check/describe";
import { selectionKey, type Selection } from "../document/selection";
import { reactionsOfEvent, type SceneEvent } from "../document/reactions";
import { groupsOf } from "../document/conditions";
import { ACTION_TITLE, fieldEventTitle, type ReactionSource } from "../inspector/facts";
import { consoleEffectText } from "../inspector/reaction-text";
import type { TreeItem } from "../tree/tree-model";

/** The selection of an event of the tab. */
export type EventSelection = Extract<Selection, { kind: "event" }>;

/**
 * The key of an event inside a selection: `enter`, `zone:<id>`, `key:<id>`, `field:<id>`.
 *
 * @param e - The event.
 * @returns The key.
 */
export function eventKey(e: SceneEvent): string {
  if (e === "enter") return "enter";
  if ("zone" in e) return `zone:${e.zone}`;
  if ("key" in e) return `key:${e.key}`;
  if ("menu" in e) return `menu:${e.menu}/${e.item}`;
  if ("place" in e) return `over:${e.place}/${e.item}`;
  return `field:${e.field}`;
}

/**
 * The event of a key; the inverse of {@link eventKey}.
 *
 * @param key - The key.
 * @returns The event.
 */
export function eventOf(key: string): SceneEvent {
  if (key === "enter") return "enter";
  const at = key.indexOf(":");
  const kind = key.slice(0, at);
  const id = key.slice(at + 1);
  if (kind === "zone") return { zone: id };
  if (kind === "key") return { key: id };
  if (kind === "menu" || kind === "over") {
    const slash = id.indexOf("/");
    const menu = id.slice(0, slash);
    const item = id.slice(slash + 1);
    return kind === "menu" ? { menu, item } : { place: menu, item };
  }
  return { field: id };
}

/**
 * The selection of an event.
 *
 * @param device - The device id.
 * @param scene - The scene id.
 * @param e - The event.
 * @returns The selection.
 */
export function eventSelection(device: string, scene: string, e: SceneEvent): EventSelection {
  return { kind: "event", device, scene, event: eventKey(e) };
}

/**
 * The event of a source of reactions as the inspector names it.
 *
 * @param src - The source.
 * @returns The event.
 */
export function eventOfSource(src: ReactionSource): SceneEvent {
  if (src.kind === "enter") return "enter";
  if (src.kind === "zone") return { zone: src.zone };
  if (src.kind === "key") return { key: src.key };
  return { field: src.field };
}

/** The kind of the source of an event. */
export type EventKind = "enter" | "zone" | "key" | "field" | "menu";

/**
 * The kind of the source of an event.
 *
 * @param e - The event.
 * @returns The kind.
 */
export function eventKind(e: SceneEvent): EventKind {
  return e === "enter" ? "enter" : "zone" in e ? "zone" : "key" in e ? "key" : "field" in e ? "field" : "menu";
}

/**
 * The title of an event: «Вход на сцену», «Клик «Сохранить»», «Ctrl+S», «Ввод в «рег. номер»».
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param e - The event.
 * @returns The title.
 */
export function eventTitle(s: Scenario, scene: Scene, e: SceneEvent): string {
  if (e === "enter") return "Вход на сцену";
  if ("zone" in e) {
    const z = scene.zones?.find((x) => x.id === e.zone);
    return `${ACTION_TITLE[z?.action ?? "click"]} «${z?.title ?? e.zone}»`;
  }
  if ("key" in e) return scene.keys?.find((x) => x.id === e.key)?.keys ?? e.key;
  if ("field" in e) return fieldEventTitle(s, e.field);
  return `Пункт «${menuItemTitle(s, e.item)}»${"place" in e ? " на этой сцене" : ""}`;
}

/**
 * The title of a menu item, or its id.
 *
 * @param s - The scenario.
 * @param item - The item id.
 * @returns The title.
 */
export function menuItemTitle(s: Scenario, item: string): string {
  return s.menus?.flatMap((m) => m.items).find((it) => it.id === item)?.title ?? item;
}

/**
 * The line «Источник» of the panel: «Зона «…»», «Сочетание Ctrl+S», «Поле «…» на сцене»; entering a scene has none.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param e - The event.
 * @returns The line, or `null` for entering the scene.
 */
export function sourceText(s: Scenario, scene: Scene, e: SceneEvent): string | null {
  if (e === "enter") return null;
  if ("zone" in e) return `Зона «${scene.zones?.find((x) => x.id === e.zone)?.title ?? e.zone}»`;
  if ("key" in e) return `Сочетание ${scene.keys?.find((x) => x.id === e.key)?.keys ?? e.key}`;
  if ("field" in e) return `Поле «${fieldTitle(s, e.field)}» на сцене`;
  const menu = "menu" in e ? e.menu : e.place;
  return `Меню «${s.menus?.find((m) => m.id === menu)?.title ?? menu}»${"place" in e ? " на этой сцене" : ""}`;
}

/**
 * The selection of the source of an event in the «Структура» tab: the zone, the key binding, the field place, or the
 * scene itself.
 *
 * @param device - The device id.
 * @param scene - The scene id.
 * @param e - The event.
 * @returns The selection.
 */
export function sourceSelection(device: string, scene: string, e: SceneEvent): Selection {
  if (e === "enter") return { kind: "scene", device, scene };
  if ("zone" in e) return { kind: "zone", device, scene, zone: e.zone };
  if ("key" in e) return { kind: "key", device, scene, key: e.key };
  if ("menu" in e) return { kind: "menu", menu: e.menu };
  if ("place" in e) return { kind: "menuPlace", device, scene, menu: e.place };
  return { kind: "fieldPlace", device, scene, field: e.field };
}

/**
 * The title of a field, or its id.
 *
 * @param s - The scenario.
 * @param id - The field id.
 * @returns The title.
 */
export function fieldTitle(s: Scenario, id: string): string {
  return s.fields?.find((f) => f.id === id)?.title ?? id;
}

/**
 * The text of a value of a field: an option's label, «да» / «нет», the text itself.
 *
 * @param f - The field, if known.
 * @param v - The value.
 * @returns The text.
 */
export function valueText(f: FieldDef | undefined, v: FieldValue): string {
  if (typeof v === "boolean") return v ? "да" : "нет";
  if (f?.kind === "choice") return f.options?.find((o) => o.value === v)?.label ?? v;
  return v;
}

/**
 * The text of an object of a scene a reaction shows, hides or a condition checks: an element by its id, a zone and a
 * field place by their titles.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param target - `<id>`, `zone:<id>` or `field:<field>`.
 * @returns The text.
 */
export function objectText(s: Scenario, scene: Scene, target: string): string {
  if (target.startsWith("zone:")) {
    const id = target.slice(5);
    return `зона «${scene.zones?.find((z) => z.id === id)?.title ?? id}»`;
  }
  if (target.startsWith("field:")) return `поле «${fieldTitle(s, target.slice(6))}»`;
  return target;
}

/** The objects of a scene a reaction shows, hides or toggles, or a condition checks: elements, zones, field places. */
export interface SceneObjectOption {
  value: string;
  label: string;
  group: string;
}

/**
 * The objects of a scene for «С чем» and «Элемент виден»: the elements but the screenshot, the zones, the field
 * places.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @returns The options, grouped.
 */
export function sceneObjects(s: Scenario, scene: Scene): SceneObjectOption[] {
  const els = (scene.elements ?? []).slice(1).map((e) => ({ value: e.id, label: e.id, group: "Элементы" }));
  const zones = (scene.zones ?? []).map((z) => ({ value: `zone:${z.id}`, label: z.title ?? z.id, group: "Зоны" }));
  const fields = (scene.fields ?? []).map((p) => ({ value: `field:${p.field}`, label: fieldTitle(s, p.field), group: "Поля" }));
  return [...els, ...zones, ...fields];
}

/**
 * A delay as the wireframe writes it: «0,3 с».
 *
 * @param ms - The delay.
 * @returns The text.
 */
export function delayText(ms: number): string {
  return `${String(ms / 1000).replace(".", ",")} с`;
}

/** What a reaction does, the kinds of «Что сделать» (decision Э4-6). */
export type EffectKind = "goto" | "show" | "hide" | "toggle" | "set" | "clear" | "operation" | "finish" | "fail";

/** The titles of the kinds of reactions in the order of «Что сделать». */
export const EFFECT_TITLE: Record<EffectKind, string> = {
  goto: "Перейти на сцену",
  show: "Показать",
  hide: "Скрыть",
  toggle: "Переключить видимость",
  set: "Вписать значение",
  clear: "Очистить поле",
  operation: "Отметить операцию",
  finish: "Завершить прогон",
  fail: "Провал",
};

/**
 * The kind of a reaction.
 *
 * @param e - The reaction.
 * @returns The kind.
 */
export function effectKind(e: Effect): EffectKind {
  return (Object.keys(EFFECT_TITLE) as EffectKind[]).find((k) => k in e) ?? "goto";
}

/**
 * The text of a reaction as a sentence: «Перейти: Карточка · подтверждение», «Показать save-error».
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param scene - The scene.
 * @param e - The reaction.
 * @returns The text.
 */
export function effectText(s: Scenario, v: Variant | undefined, scene: Scene, e: Effect): string {
  if ("goto" in e) return `Перейти: ${v?.scenes.find((x) => x.id === e.goto)?.title ?? e.goto}`;
  if ("show" in e) return `Показать ${objectText(s, scene, e.show)}`;
  if ("hide" in e) return `Скрыть ${objectText(s, scene, e.hide)}`;
  if ("toggle" in e) return `Переключить ${objectText(s, scene, e.toggle)}`;
  if ("set" in e) {
    const f = s.fields?.find((x) => x.id === e.set);
    return `Вписать: ${fieldTitle(s, e.set)} = ${valueText(f, e.value)}`;
  }
  if ("clear" in e) return `Очистить: ${fieldTitle(s, e.clear)}`;
  if ("operation" in e) return `Отметить операцию «${s.operations?.find((o) => o.id === e.operation)?.title ?? e.operation}»`;
  if ("finish" in e) return "Завершить прогон";
  if ("fail" in e) return `Провал${e.fail.error ? `: ${e.fail.error}` : ""}`;
  return consoleEffectText(s, e);
}

/**
 * The line of a reaction in the tree and the panel: lower case first, the delay after a comma.
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param scene - The scene.
 * @param e - The reaction.
 * @returns «перейти: Карточка · подтверждение, через 0,3 с».
 */
export function effectLine(s: Scenario, v: Variant | undefined, scene: Scene, e: Effect): string {
  const text = effectText(s, v, scene, e).replace(/^./, (c) => c.toLowerCase());
  return e.delayMs ? `${text}, через ${delayText(e.delayMs)}` : text;
}

/**
 * The short text of a rule set: its first rule, «…» when there are more.
 *
 * @param set - The rules.
 * @returns The text.
 */
export function rulesText(set: AnswerRuleSet): string {
  const first = set.rules[0];
  if (!first) return "правило не задано";
  return `${ruleTitleOf(first, set.unit ?? "")}${set.rules.length > 1 ? " …" : ""}`;
}

/**
 * The text of one condition.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param a - The condition.
 * @returns «поля заполнены: 4», «Способ доставки = Курьер», «save-error виден».
 */
export function atomText(s: Scenario, scene: Scene, a: ConditionAtom): string {
  if ("filled" in a) return `поля заполнены: ${a.filled.length}`;
  if ("empty" in a) return `поля пустые: ${a.empty.length}`;
  if ("field" in a && "is" in a) return `${fieldTitle(s, a.field)} = ${valueText(s.fields?.find((f) => f.id === a.field), a.is)}`;
  if ("field" in a) return `${fieldTitle(s, a.field)} ~ ${rulesText(a.check)}`;
  if ("visible" in a) return `${objectText(s, scene, a.visible)} виден`;
  if ("hidden" in a) return `${objectText(s, scene, a.hidden)} скрыт`;
  if ("operation" in a) {
    const t = s.operations?.find((o) => o.id === a.operation)?.title ?? a.operation;
    return `операция «${t}» ${a.done ? "выполнена" : "не выполнена"}`;
  }
  if ("valid" in a) return a.valid ? "значение верное" : "значение неверное";
  if ("matches" in a) return `~ ${rulesText(a.matches)}`;
  if ("blank" in a) return a.blank ? "поле пустое" : "поле не пустое";
  if ("mode" in a) return `режим консоли «${s.consoles?.find((c) => c.id === a.console)?.modes.find((m) => m.id === a.mode)?.title ?? a.mode}»`;
  if ("flag" in a) return `флаг ${a.flag} дан`;
  if ("arg" in a) return `аргумент ${a.arg} ~ ${rulesText(a.check)}`;
  return `строка ~ ${a.line}`;
}

/**
 * The text of a reaction condition for the tree: «поля заполнены: 4 и рег. номер ~ … или не save-error виден».
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param when - The condition.
 * @returns The text; an emptied condition — «условие не задано».
 */
export function conditionText(s: Scenario, scene: Scene, when: Parameters<typeof groupsOf>[0]): string {
  const groups = groupsOf(when);
  if (!groups.length) return "условие не задано";
  const term = (t: Term) => ("not" in t ? `не ${atomText(s, scene, t.not)}` : atomText(s, scene, t));
  return groups.map((g) => g.map(term).join(" и ")).join(" или ");
}

/** The parts of an event's reactions as the panel shows them. */
export interface EventLayout {
  /** The branches with a condition, by their index in `branches`. */
  cases: number[];
  /** The branch without a condition, the last one, if any. */
  tail: number | null;
  /** «иначе» shows: there are branches with a condition. */
  otherwise: boolean;
}

/**
 * How the panel lays out the reactions of an event: the branches with a condition as «Если», then «иначе» — the
 * branch without a condition, or `otherwise`. Without a condition anywhere the reactions stand as one list.
 *
 * @param r - The reactions.
 * @returns The layout.
 */
export function layoutOf(r: Reactions): EventLayout {
  const branches = r.branches ?? [];
  const cases = branches.map((b, i) => (b.when !== undefined ? i : -1)).filter((i) => i >= 0);
  const open = branches.findIndex((b) => b.when === undefined);
  return { cases, tail: open >= 0 ? open : null, otherwise: cases.length > 0 };
}

/**
 * The rows under an event in the tree: one per branch — the condition, then the reactions; «иначе» last.
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param scene - The scene.
 * @param r - The reactions.
 * @param refusal - `otherwise` is the refusal of the system (a zone, a key binding).
 * @returns The rows.
 */
export function branchRows(
  s: Scenario, v: Variant | undefined, scene: Scene, r: Reactions, refusal: boolean,
): NonNullable<TreeItem["rx"]>[] {
  const lines = (list: readonly Effect[]) => {
    const out = list.map((e) => effectLine(s, v, scene, e));
    return out.length ? out : ["ничего"];
  };
  const branches = r.branches ?? [];
  const rows: NonNullable<TreeItem["rx"]>[] = branches.map((b) => (b.when !== undefined
    ? { mark: { icon: "split", tip: "Если" }, cond: conditionText(s, scene, b.when), acts: lines(b.effects) }
    : { acts: lines(b.effects) }));
  const hasCases = branches.some((b) => b.when !== undefined);
  if (r.otherwise !== undefined || (hasCases && refusal && !branches.some((b) => b.when === undefined))) {
    const list = [...(refusal ? ["отказ системы"] : []), ...(r.otherwise ?? []).map((e) => effectLine(s, v, scene, e))];
    rows.push({ mark: { icon: "corner-down-right", tip: "Иначе" }, acts: list.length ? list : ["ничего"] });
  }
  return rows;
}

/**
 * Whether reactions hold anything: a branch or «Иначе».
 *
 * @param r - The reactions.
 * @returns `true` when the event is written in the document.
 */
const written = (r: Reactions | undefined): boolean => !!r && (r.branches !== undefined || r.otherwise !== undefined);

/**
 * The rows of the «Реакции» tab for a device: its scenes, under each «Вход на сцену» and the groups of its events.
 * A field place the participant does not edit has no event and is not listed; a zone that copies text has no
 * reactions (exchange-format.md, section 10).
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param thumbOf - The thumbnail of a scene.
 * @returns The rows of the scenes.
 */
export function reactionsTree(s: Scenario, v: Variant, thumbOf: (sc: Scene) => string | undefined): TreeItem[] {
  return v.scenes.map((sc) => {
    const sceneSel: Selection = { kind: "scene", device: v.id, scene: sc.id };
    const evRow = (e: SceneEvent, icon = "zap"): TreeItem => {
      const sel = eventSelection(v.id, sc.id, e);
      const r = reactionsOfEvent(sc, e);
      const title = eventTitle(s, sc, e);
      if (!written(r)) return { key: selectionKey(sel), sel, label: title, icon, muted: true, meta: "нет реакций", menu: true, add: "case" };
      const refusal = eventKind(e) === "zone" || eventKind(e) === "key";
      const rows = branchRows(s, v, sc, r!, refusal);
      return {
        key: selectionKey(sel), sel, label: title, icon, menu: true, add: "case", open: true,
        // A row of a branch leads to the branch in the panel (decision Э4-12); «иначе» — to the event.
        children: rows.map((rx, i) => {
          const at: Selection = i < (r!.branches?.length ?? 0) ? { ...sel, branch: i } : sel;
          return { key: at === sel ? `${selectionKey(sel)}|row=${i}` : selectionKey(at), sel: at, label: rx.cond ?? rx.acts.join(", "), rx };
        }),
      };
    };
    const group = (label: string, icon: string, events: SceneEvent[]): TreeItem[] => {
      if (!events.length) return [];
      const n = events.filter((e) => written(reactionsOfEvent(sc, e))).length;
      return [{
        key: `${selectionKey(sceneSel)}|group=${label}`, sel: sceneSel, label, icon, meta: `${n} из ${events.length}`, open: true,
        children: events.map((e) => evRow(e)),
      }];
    };
    const zones = (sc.zones ?? []).filter((z) => z.copyText === undefined).map((z): SceneEvent => ({ zone: z.id }));
    const keys = (sc.keys ?? []).map((k): SceneEvent => ({ key: k.id }));
    const fields = (sc.fields ?? []).filter((p) => p.editable !== false).map((p): SceneEvent => ({ field: p.field }));
    const all: SceneEvent[] = ["enter", ...zones, ...keys, ...fields];
    const count = all.filter((e) => written(reactionsOfEvent(sc, e))).length;
    return {
      key: selectionKey(sceneSel),
      sel: sceneSel,
      label: sc.title ?? sc.id,
      thumb: thumbOf(sc),
      meta: count ? String(count) : undefined,
      children: [
        evRow("enter"),
        ...group("Зоны", "mouse-pointer-click", zones),
        ...group("Клавиши", "keyboard", keys),
        ...group("Поля", "text-cursor-input", fields),
      ],
    };
  });
}

/** A kind of a condition row: what «Что проверяем» offers. */
export type AtomKind =
  | "valid" | "invalid" | "matches" | "blank"
  | "filled" | "field" | "visible"
  /** Kinds a document may hold that the list does not offer: shown while a row has them. */
  | "empty" | "hidden" | "operation";

/** One kind of «Что проверяем»: title, icon and the hint at the right of the list. */
export interface AtomKindInfo {
  kind: AtomKind;
  title: string;
  icon: string;
  meta: string;
}

/** The kinds over the value just entered: only for the event of entering a value (card 6.7). */
const COMMIT_KINDS: AtomKindInfo[] = [
  { kind: "valid", title: "Значение верное", icon: "circle-check", meta: "по правилам поля" },
  { kind: "invalid", title: "Значение неверное", icon: "circle-x", meta: "по правилам поля" },
  { kind: "matches", title: "Совпадает с правилом", icon: "regex", meta: "правило" },
  { kind: "blank", title: "Поле пустое", icon: "circle-dashed", meta: "" },
];

/** The kinds of every event (card 6.3). */
const COMMON_KINDS: AtomKindInfo[] = [
  { kind: "filled", title: "Поля заполнены", icon: "list-checks", meta: "поля" },
  { kind: "field", title: "Значение поля", icon: "text-cursor-input", meta: "поле и правила" },
  { kind: "visible", title: "Элемент виден", icon: "eye", meta: "элемент" },
];

/** The kinds the list does not offer, by the record a loaded document may hold. */
const EXTRA_KINDS: AtomKindInfo[] = [
  { kind: "empty", title: "Поля пустые", icon: "list-x", meta: "поля" },
  { kind: "hidden", title: "Элемент скрыт", icon: "eye-off", meta: "элемент" },
  { kind: "operation", title: "Операция выполнена", icon: "list-checks", meta: "операция" },
];

/**
 * The kind of a condition.
 *
 * @param a - The condition.
 * @returns The kind.
 */
export function atomKind(a: ConditionAtom): AtomKind {
  if ("filled" in a) return "filled";
  if ("empty" in a) return "empty";
  if ("field" in a) return "field";
  if ("visible" in a) return "visible";
  if ("hidden" in a) return "hidden";
  if ("operation" in a) return "operation";
  if ("valid" in a) return a.valid ? "valid" : "invalid";
  if ("matches" in a) return "matches";
  return "blank";
}

/**
 * The kinds «Что проверяем» offers: the ones over the value for the event of entering a value, then the common ones;
 * a kind the list does not offer stays while the row holds it.
 *
 * @param commit - The event of entering a value.
 * @param current - The kind of the row, if any.
 * @returns The kinds.
 */
export function atomKinds(commit: boolean, current?: AtomKind): AtomKindInfo[] {
  const base = [...(commit ? COMMIT_KINDS : []), ...COMMON_KINDS];
  const extra = EXTRA_KINDS.find((k) => k.kind === current);
  return extra ? [...base, extra] : base;
}

/** An empty rule set: the author writes the rules next. */
export const NO_RULES: AnswerRuleSet = { answerKind: "text", join: "any", rules: [] };

/**
 * The first value of a field in a condition «Значение поля»: the first option, «да», or no rules yet.
 *
 * @param f - The field.
 * @returns The condition.
 */
export function fieldAtom(f: FieldDef): ConditionAtom {
  if (f.kind === "choice") return { field: f.id, is: f.options?.[0]?.value ?? "" };
  if (f.kind === "check") return { field: f.id, is: true };
  return { field: f.id, check: NO_RULES };
}

/**
 * A condition of a kind with its first values.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param kind - The kind.
 * @param own - The field of the event of entering a value, if it is one.
 * @returns The condition, or `null` when the scenario has nothing to check of that kind.
 */
export function newAtom(s: Scenario, scene: Scene, kind: AtomKind, own?: string): ConditionAtom | null {
  const fields = s.fields ?? [];
  switch (kind) {
    case "valid": return { valid: true };
    case "invalid": return { valid: false };
    case "matches": return { matches: NO_RULES };
    case "blank": return { blank: true };
    case "filled": return { filled: [] };
    case "empty": return { empty: [] };
    case "field": {
      const f = fields.find((x) => x.id === own) ?? fields[0];
      return f ? fieldAtom(f) : null;
    }
    case "visible":
    case "hidden": {
      const first = sceneObjects(s, scene)[0];
      if (!first) return null;
      return kind === "visible" ? { visible: first.value } : { hidden: first.value };
    }
    case "operation": {
      const op = s.operations?.[0];
      return op ? { operation: op.id, done: true } : null;
    }
  }
}

/**
 * The first value a field takes in «Вписать значение»: the first option, «да», an empty text.
 *
 * @param f - The field.
 * @returns The value.
 */
export function firstValue(f: FieldDef): FieldValue {
  if (f.kind === "choice") return f.options?.[0]?.value ?? "";
  if (f.kind === "check") return true;
  return "";
}

/**
 * A reaction of a kind with its first values, keeping the delay of the one it replaces.
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param scene - The scene.
 * @param kind - The kind.
 * @param delayMs - The delay to keep.
 * @returns The reaction, or `null` when there is nothing to point it at (no other scene, no object, no field).
 */
export function newEffect(s: Scenario, v: Variant, scene: Scene, kind: EffectKind, delayMs?: number): Effect | null {
  const delay = delayMs ? { delayMs } : {};
  const field = s.fields?.[0];
  switch (kind) {
    case "goto": {
      const to = v.scenes.find((x) => x.id !== scene.id) ?? v.scenes[0];
      return to ? { goto: to.id, ...delay } : null;
    }
    case "show":
    case "hide":
    case "toggle": {
      const first = sceneObjects(s, scene)[0];
      if (!first) return null;
      return { [kind]: first.value, ...delay } as unknown as Effect;
    }
    case "set": return field ? { set: field.id, value: firstValue(field), ...delay } : null;
    case "clear": return field ? { clear: field.id, ...delay } : null;
    case "operation": {
      const op = s.operations?.[0];
      return op ? { operation: op.id, ...delay } : null;
    }
    case "finish": return { finish: {}, ...delay };
    case "fail": return { fail: {}, ...delay };
  }
}

/** The highest delay of a reaction (exchange-format.md, section 6.1). */
export const MAX_DELAY = 60000;

/** The message under «Задержка, мс» for anything but a whole number in range. */
export const DELAY_ERROR = "Целое число от 0 до 60 000";

/**
 * The check of a delay typed into «Задержка, мс».
 *
 * @param text - What was typed; empty — no delay.
 * @returns The message under the field, or `null`.
 */
export function delayError(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  // One text for both cases, as the other number fields of the editor (owner, 2026-12-13).
  return /^\d+$/.test(t) && Number(t) <= MAX_DELAY ? null : DELAY_ERROR;
}
