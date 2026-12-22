/**
 * @module shared/sim/protocol-rows
 *
 * The protocol of a run as the author reads it: one row per event of the engine, in words
 * (PLAN_sim_e5_run.md, Э5-4; cards 11.2 and 11.3 of `docs/specs/sim-scenario/editor-screens.md`).
 * The author's test run shows these rows beside the player, and the server writes the same rows
 * into the Excel file of «Выгрузить протокол в Excel», so the screen and the file never differ.
 *
 * Rules of stage Р1, decided by the owner 2026-12-14:
 * - an accepted action has no tag (Э5-9): without routes every accepted action is an idle step, so
 *   a tag by step would mark the whole run. Tags say what is worth noticing — «промах», «отказ»,
 *   «верно» / «неверно» of a value, «операция», «подсказка», «провал»;
 * - the column «Цена» holds the system cost the engine counts (Э5-10): `shared/sim/costs`;
 * - a hint and its closing are rows of their own (Э5-11).
 *
 * Stage Э6 adds the rows of the keyboard and menus with their system costs: a focus step names where
 * focus went, a menu item reads «Меню «Файл» › «Создать документ»», opening and closing a menu say so,
 * and a value chosen with a key says «клавиша».
 *
 * Stage К1 adds the console: a line sent, an answer to a prompt (a secret one without its text) and a console
 * key, with the costs `command` and `fieldKey`; a line that did not run is tagged «ошибка».
 *
 * Pure and framework-free.
 */
import type { ActionCosts, FieldDef, KeyBinding, MenuDef, Scene, SimEvent, Zone } from "./contract";
import { actionCost, fieldCost, kindCost, missCost } from "./costs";
import type { PlayableScenario } from "./variant";

/** The tone of a row's tag: the colours of the editor's `Tag`. */
export type ProtocolTagTone = "error" | "success" | "accent" | "warning";

/** One row of the protocol. */
export interface ProtocolRow {
  /** Milliseconds since the run started. */
  t: number;
  /** The time as «m:ss». */
  time: string;
  /** What happened, in words. */
  action: string;
  /** A tag beside the action, when the row is worth noticing. */
  tag?: { text: string; tone: ProtocolTagTone };
  /** How it was done: «мышь», «клавиатура», «набор», «вставка», «клавиша»; empty — not an action. */
  via: string;
  /** The cost in the engine's units with a decimal comma; «—» — the row costs nothing. */
  cost: string;
}

/** Words of a zone's action kind after its title; a plain click has none. */
const KIND_WORDS: Record<string, string> = {
  dblclick: "двойной клик",
  rightclick: "правый клик",
  hover: "наведение",
  drag: "перетаскивание",
};

/** Titles of the outcomes of a goal event. */
const OUTCOME_WORDS: Record<string, string> = {
  success: "Цель достигнута",
  partial: "Цель достигнута частично",
  fail: "Цель не достигнута",
  finale: "Финал",
  exited: "Выход досрочно",
  declared: "Участник завершил",
  timeout: "Время вышло",
};

/**
 * A time as «m:ss».
 *
 * @param ms - Milliseconds.
 * @returns The time.
 */
export function protocolTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * A cost with a decimal comma: `0.5` → «0,5».
 *
 * @param n - The cost.
 * @returns The text.
 */
export function costText(n: number): string {
  return String(Math.round(n * 100) / 100).replace(".", ",");
}

/**
 * The value of a field in words: a choice by its option's label, a check box as «отмечен» /
 * «снят», a text as typed.
 *
 * @param def - The field, if known.
 * @param value - The value as the protocol stores it.
 * @returns The words.
 */
export function fieldValueWords(def: FieldDef | undefined, value: string): string {
  if (def?.kind === "check") return value === "true" ? "отмечен" : "снят";
  if (def?.kind === "choice") return def.options?.find((o) => o.value === value)?.label ?? value;
  return value === "" ? "—" : value;
}

/**
 * The rows of a protocol.
 *
 * @param events - The protocol: `SimResult.events` or the live protocol of the player.
 * @param scenario - The played device view of the scenario.
 * @returns One row per event, in order.
 */
export function protocolRows(events: readonly SimEvent[], scenario: PlayableScenario): ProtocolRow[] {
  const scenes = new Map<string, Scene>(scenario.scenes.map((s) => [s.id, s]));
  const fields = new Map<string, FieldDef>(scenario.fields.map((f) => [f.id, f]));
  const costs: ActionCosts | undefined = scenario.settings.costs;
  const menus = new Map<string, MenuDef>(scenario.menus.map((m) => [m.id, m]));
  const consoleTitle = (id: string) => `«${scenario.consoles.find((c) => c.id === id)?.title ?? id}»`;
  const modeTitle = (console: string, mode: string) => `«${scenario.consoles.find((c) => c.id === console)?.modes.find((m) => m.id === mode)?.title ?? mode}»`;
  const menuTitle = (id: string) => `«${menus.get(id)?.title ?? id}»`;
  const itemTitle = (menu: string, item: string) => `«${menus.get(menu)?.items.find((i) => i.id === item)?.title ?? item}»`;
  const targetWords = (scene: string, target: string): string => {
    if (target.startsWith("zone:")) return actionWords(actionOf(scene, target.slice(5)), target.slice(5));
    if (target.startsWith("field:")) return `«${fieldTitle(target.slice(6))}»`;
    if (target.startsWith("menu:")) {
      const [menu, item] = target.slice(5).split("/");
      return `${menuTitle(menu)} › ${itemTitle(menu, item)}`;
    }
    return target;
  };
  const sceneTitle = (id: string) => scenes.get(id)?.title ?? id;
  const fieldTitle = (id: string) => fields.get(id)?.title ?? id;
  const actionOf = (scene: string, id: string): Zone | KeyBinding | undefined => {
    const s = scenes.get(scene);
    return s?.zones?.find((z) => z.id === id) ?? s?.keys?.find((k) => k.id === id);
  };
  const actionWords = (a: Zone | KeyBinding | undefined, id: string): string => {
    if (!a) return `«${id}»`;
    if ("keys" in a) return a.keys;
    const kind = KIND_WORDS[a.action ?? "click"];
    return `«${a.title ?? a.id}»${kind ? ` · ${kind}` : ""}`;
  };

  return events.map((e): ProtocolRow => {
    const base = { t: e.t, time: protocolTime(e.t) };
    switch (e.type) {
      case "enter":
        return { ...base, action: `Вход: ${sceneTitle(e.scene)}`, via: "", cost: "" };
      case "action": {
        if (e.menu !== undefined) {
          return {
            ...base,
            action: `Меню ${menuTitle(e.menu)} › ${itemTitle(e.menu, e.id)}`,
            via: e.via === "keyboard" ? "клавиатура" : "мышь",
            cost: costText(kindCost(e.via === "keyboard" ? "key" : "click", costs)),
          };
        }
        const a = actionOf(e.scene, e.id);
        const via = e.via === "keyboard" || (a && "keys" in a) ? "keyboard" : "pointer";
        return {
          ...base,
          action: actionWords(a, e.id),
          via: via === "keyboard" ? "клавиатура" : "мышь",
          cost: a ? costText(actionCost(a, costs, via)) : "—",
        };
      }
      case "blocked": {
        const a = actionOf(e.scene, e.id);
        return {
          ...base,
          action: e.menu !== undefined ? `Меню ${menuTitle(e.menu)} › ${itemTitle(e.menu, e.id)}` : actionWords(a, e.id),
          tag: { text: "отказ", tone: "error" },
          via: e.via === "keyboard" || (a && "keys" in a) ? "клавиатура" : "мышь",
          cost: "—",
        };
      }
      case "miss":
        return { ...base, action: "Мимо зон", tag: { text: "промах", tone: "error" }, via: "мышь", cost: costText(missCost(costs)) };
      case "value": {
        const def = fields.get(e.field);
        return {
          ...base,
          action: `${fieldTitle(e.field)} = ${fieldValueWords(def, e.value)}`,
          ...(e.correct === null ? {} : { tag: e.correct ? { text: "верно", tone: "success" as const } : { text: "неверно", tone: "error" as const } }),
          // The engine writes `via` for a paste and a key: a text value without it was typed, a flag or a choice was clicked.
          via: e.via === "paste" ? "вставка" : e.via === "key" ? "клавиша" : e.via === "type" || def?.kind === "text" ? "набор" : "мышь",
          cost: costText(fieldCost(costs, e.via === "key")),
        };
      }
      case "hint":
        return { ...base, action: "Подсказка", tag: { text: "подсказка", tone: "warning" }, via: "", cost: "—" };
      case "hintclose":
        return { ...base, action: "Подсказка закрыта", via: "", cost: "—" };
      case "op":
        return {
          ...base,
          action: scenario.operations.find((o) => o.id === e.id)?.title ?? e.id,
          tag: { text: "операция", tone: "accent" },
          via: "",
          cost: "—",
        };
      case "copy":
        return { ...base, action: `Скопировано: «${actionOf(e.scene, e.id)?.title ?? e.id}»`, via: "мышь", cost: "—" };
      case "goal":
        if (e.end === "abort") {
          return { ...base, action: e.error ? `Провал: ${e.error}` : "Провал", tag: { text: "провал", tone: "error" }, via: "", cost: "—" };
        }
        return { ...base, action: e.finale ? `Финал: ${e.finale}` : OUTCOME_WORDS[e.outcome] ?? e.outcome, via: "", cost: "—" };
      case "exit":
        return { ...base, action: "Выход досрочно", via: "", cost: "—" };
      case "timeout":
        return { ...base, action: "Время вышло", via: "", cost: "—" };
      case "declare":
        return { ...base, action: "Участник завершил", via: "", cost: "—" };
      case "focus":
        return {
          ...base,
          action: e.target !== undefined ? `${e.key} → ${targetWords(e.scene, e.target)}` : `${e.key} → фокус снят`,
          via: "клавиатура",
          cost: costText(kindCost("focus", costs)),
        };
      case "menu": {
        const keyboard = e.via === "keyboard";
        const kind = menus.get(e.menu)?.kind;
        if (!e.open) {
          return { ...base, action: `Меню ${menuTitle(e.menu)} закрыто`, via: keyboard ? "клавиатура" : "мышь", cost: costText(kindCost(keyboard ? "focus" : "click", costs)) };
        }
        // Without an item: the bar highlighted by Alt or F10, or a context menu opened on an object.
        const cost = e.item !== undefined
          ? kindCost(keyboard ? "key" : "click", costs)
          : kind === "bar" ? kindCost("focus", costs) : kindCost(keyboard ? "key" : "rightclick", costs);
        return {
          ...base,
          action: e.item !== undefined ? `Меню ${menuTitle(e.menu)} › ${itemTitle(e.menu, e.item)}` : `Меню ${menuTitle(e.menu)}`,
          via: keyboard ? "клавиатура" : "мышь",
          cost: costText(cost),
        };
      }
      case "command": {
        // An unparsed line is a fault unless the console says otherwise: a fault costs nothing (result-format.md, section 9).
        const fault = e.error !== undefined && scenario.consoles.find((c) => c.id === e.console)?.parseFault !== false;
        return {
          ...base,
          action: `${consoleTitle(e.console)}: ${e.line}${e.next !== undefined ? ` → ${modeTitle(e.console, e.next)}` : ""}`,
          ...(e.error !== undefined ? { tag: { text: fault ? "отказ" : "ошибка", tone: "error" as const } } : {}),
          via: "набор",
          cost: fault ? "—" : costText(kindCost("command", costs)),
        };
      }
      case "answer":
        return {
          ...base,
          action: e.cancelled
            ? `${consoleTitle(e.console)}: запрос отменён`
            : `${consoleTitle(e.console)}: ответ ${e.line !== undefined ? `«${e.line}»` : "скрыт"}${e.next !== undefined ? ` → ${modeTitle(e.console, e.next)}` : ""}`,
          via: e.cancelled ? "клавиатура" : "набор",
          cost: e.cancelled ? "—" : costText(kindCost("command", costs)),
        };
      case "consolekey": {
        const free = e.key === "Ctrl+L" || e.key === "Ctrl+C";
        return { ...base, action: `${consoleTitle(e.console)}: ${e.key}`, via: "клавиатура", cost: free ? "—" : costText(kindCost("fieldKey", costs)) };
      }
    }
  });
}
