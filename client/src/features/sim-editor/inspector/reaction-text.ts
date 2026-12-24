/**
 * @module features/sim-editor/inspector/reaction-text
 * @description Reactions and events in words, as the accepted wireframe writes them (plan Э4; cards 5.9, 6.1–6.14,
 * 8.16): «Перейти: Карточка», «Показать courier-note», «Отметить операцию «…»», «Ввод в «…»». One place for the texts
 * the reactions tab, the deletion dialogs and the inspector share.
 */
import type { ConditionAtom, Effect, ReactionWhen, Scenario } from "@shared/sim/contract";
import { rowsOf } from "../document/conditions";
import type { SceneEvent } from "../document/reactions";
import { ACTION_TITLE, fieldEventTitle } from "./facts";

/**
 * An object a reaction acts on, in words: an element by its id, a zone or a field place by its title.
 *
 * @param s - The scenario.
 * @param target - `<element>`, `zone:<id>` or `field:<field>`.
 * @returns The text.
 */
export function targetText(s: Scenario, target: string): string {
  if (target.startsWith("field:")) {
    const id = target.slice(6);
    return `поле «${s.fields?.find((f) => f.id === id)?.title ?? id}»`;
  }
  if (target.startsWith("zone:")) {
    const id = target.slice(5);
    const z = s.variants.flatMap((v) => v.scenes.flatMap((x) => x.zones ?? [])).find((x) => x.id === id);
    return `зону «${z?.title ?? id}»`;
  }
  return target;
}

/**
 * A reaction in words (the wireframe's `effectText`).
 *
 * @param s - The scenario.
 * @param e - The reaction.
 * @returns The text.
 */
export function describeEffect(s: Scenario, e: Effect): string {
  const field = (id: string) => s.fields?.find((f) => f.id === id);
  if ("goto" in e) {
    const sc = s.variants.flatMap((v) => v.scenes).find((x) => x.id === e.goto);
    return `Перейти: ${sc?.title ?? e.goto}`;
  }
  if ("show" in e) return `Показать ${targetText(s, e.show)}`;
  if ("hide" in e) return `Скрыть ${targetText(s, e.hide)}`;
  if ("toggle" in e) return `Переключить ${targetText(s, e.toggle)}`;
  if ("set" in e) {
    const f = field(e.set);
    const value = f?.kind === "choice" ? f.options?.find((o) => o.value === e.value)?.label ?? String(e.value)
      : typeof e.value === "boolean" ? (e.value ? "да" : "нет") : e.value;
    return `Вписать: ${f?.title ?? e.set} = ${value}`;
  }
  if ("clear" in e) return `Очистить: ${field(e.clear)?.title ?? e.clear}`;
  if ("operation" in e) return `Отметить операцию «${s.operations?.find((o) => o.id === e.operation)?.title ?? e.operation}»`;
  if ("finish" in e) return "Завершить прогон";
  if ("fail" in e) return `Провал${e.fail.error ? `: ${e.fail.error}` : ""}`;
  return consoleEffectText(s, e);
}

/**
 * A console reaction in words (stage К1): «Вывести в консоль», «Спросить в консоли», «Сменить режим».
 *
 * @param s - The scenario.
 * @param e - A reaction `print`, `ask` or `mode`.
 * @returns The text.
 */
export function consoleEffectText(s: Scenario, e: Extract<Effect, { print: string } | { ask: unknown } | { mode: string }>): string {
  if ("print" in e) return `Вывести в консоль: ${e.print.split("\n")[0]}`;
  if ("ask" in e) return `Спросить в консоли: ${e.ask.text}`;
  const mode = s.consoles?.flatMap((c) => (e.console === undefined || c.id === e.console ? c.modes : [])).find((m) => m.id === e.mode);
  return `Сменить режим: «${mode?.title ?? e.mode}»`;
}

/**
 * Quotes inside quotes: «…» becomes „…“, as the wireframe nests them.
 *
 * @param text - A text with «» quotes.
 * @returns The text for use inside «».
 */
export const nested = (text: string): string => text.replace(/«/g, "„").replace(/»/g, "“");

/**
 * One condition in words.
 *
 * @param s - The scenario.
 * @param a - The condition.
 * @param ownField - The field of the event the condition belongs to: a value of it reads as the option alone.
 * @returns The text.
 */
export function atomText(s: Scenario, a: ConditionAtom, ownField?: string): string {
  const title = (id: string) => `«${s.fields?.find((f) => f.id === id)?.title ?? id}»`;
  if ("filled" in a) return `заполнено ${a.filled.map(title).join(", ")}`;
  if ("empty" in a) return `пусто ${a.empty.map(title).join(", ")}`;
  if ("operation" in a) return `«${s.operations?.find((o) => o.id === a.operation)?.title ?? a.operation}» ${a.done ? "выполнена" : "не выполнена"}`;
  if ("visible" in a) return `видно ${targetText(s, a.visible)}`;
  if ("hidden" in a) return `скрыто ${targetText(s, a.hidden)}`;
  if ("valid" in a) return a.valid ? "значение верное" : "значение неверное";
  if ("matches" in a) return "совпадает с правилом";
  if ("blank" in a) return "поле пустое";
  if ("mode" in a) return `режим консоли «${s.consoles?.find((c) => c.id === a.console)?.modes.find((m) => m.id === a.mode)?.title ?? a.mode}»`;
  if ("flag" in a) return `флаг ${a.flag} дан`;
  if ("arg" in a) return `аргумент ${a.arg} проходит правила`;
  if ("line" in a) return `строка совпала с ${a.line}`;
  if ("check" in a) return `${title(a.field)} проходит правила`;
  const f = s.fields?.find((x) => x.id === a.field);
  const value = f?.kind === "choice" ? f.options?.find((o) => o.value === a.is)?.label ?? String(a.is)
    : typeof a.is === "boolean" ? (a.is ? "да" : "нет") : a.is;
  return a.field === ownField ? value : `${title(a.field)} = ${value}`;
}

/**
 * A reaction condition in words: the rows with «не», joined by «и» and «или».
 *
 * @param s - The scenario.
 * @param when - The condition.
 * @param ownField - The field of the event, if any.
 * @returns The text, empty for no condition.
 */
export function conditionText(s: Scenario, when: ReactionWhen | undefined, ownField?: string): string {
  return rowsOf(when).map((r, i) => `${i ? (r.join === "or" ? " или " : " и ") : ""}${r.not ? "не " : ""}${atomText(s, r.atom, ownField)}`).join("");
}

/**
 * The title of an event of a scene: «Вход на сцену», «Клик «ОК»», the keys of a binding, «Ввод в «…»».
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param event - The event.
 * @returns The title.
 */
export function eventTitle(
  s: Scenario, device: string, scene: string, event: SceneEvent | { menu: string; item: string } | { console: string; command: string; mode?: string },
): string {
  if (event === "enter") return "Вход на сцену";
  if ("console" in event) return `Команда ${event.command} в консоли «${s.consoles?.find((x) => x.id === event.console)?.title ?? event.console}»`;
  const sc = s.variants.find((v) => v.id === device)?.scenes.find((x) => x.id === scene);
  if ("zone" in event) {
    const z = sc?.zones?.find((x) => x.id === event.zone);
    return `${ACTION_TITLE[z?.action ?? "click"]} «${z?.title ?? event.zone}»`;
  }
  if ("key" in event) return sc?.keys?.find((k) => k.id === event.key)?.keys ?? event.key;
  if ("field" in event) return fieldEventTitle(s, event.field);
  const menu = "menu" in event ? event.menu : event.place;
  const m = s.menus?.find((x) => x.id === menu);
  const item = s.menus?.flatMap((x) => x.items).find((x) => x.id === event.item);
  return `Меню «${m?.title ?? menu}», пункт «${item?.title ?? event.item}»`;
}
