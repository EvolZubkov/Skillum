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
 * key, with the costs `command` and `fieldKey`.
 *
 * Stage К2 (task 13.2, cards 17.17 - 17.22) words them as the author reads a session: «Команда: <line>» with the
 * mode change «Пользователь → Привилегированный», the mode it ran in, or why it did not run («не разобрана: команды
 * нет», «нет в режиме «Интерфейс»»); «Ответ на запрос: скрыт» with «верный» / «неверный»; a cancelled prompt with
 * «Ctrl+C»; the way is «клавиатура». The attributes a line wrote are not in the protocol: {@link attributeWrites}
 * replays the run to learn them and {@link withWriteRows} puts a row «Атрибут «…»: …» with «записано» after the event
 * that changed it — a write of the value the attribute already held gives no row; the format of the protocol does not
 * change.
 *
 * Step 10 adds scrolling: one row per series, «Прокрутка «<element>» вниз · 2,5 экрана» with the tag «прокрутка», the
 * way «колесо», «полоса» or «клавиатура», the cost `scroll` and half of it per screen of the path (card 18.12).
 *
 * Pure and framework-free.
 */
import type { ActionCosts, ConsoleError, FieldDef, FieldValue, KeyBinding, MenuDef, Scene, SimEvent, Zone } from "./contract";
import { actionCost, fieldCost, kindCost, missCost } from "./costs";
import { replayRun } from "./replay";
import { frameLength, isScrolling, SCROLL_PAUSE_MS, scrollCost, tabScrollCost, tabScrolled } from "./scroll";
import type { PlayableScenario } from "./variant";

/** The tone of a row's tag: the colours of the editor's `Tag`. */
export type ProtocolTagTone = "error" | "success" | "accent" | "warning" | "neutral";

/** Why a line did not run, as the tag of its row says it (card 17.19). */
const CONSOLE_ERROR_WORDS: Record<Exclude<ConsoleError, "unavailable">, string> = {
  unknown: "не разобрана: команды нет",
  ruleFailed: "не разобрана: правило",
  unknownFlag: "не разобрана: неизвестный флаг",
  missingArg: "не разобрана: нет аргумента",
  badChoice: "не разобрана: недопустимое значение",
  conflict: "не разобрана: несовместимые флаги",
};

/** The way of a series of scrolling (card 18.12): the keys are «клавиатура», as in every other row of the protocol. */
const SCROLL_VIA_WORDS: Record<string, string> = { wheel: "колесо", bar: "полоса", key: "клавиатура" };

/**
 * A number of screens in words: «1 экран», «2 экрана», «5 экранов», «2,5 экрана». Tenths are enough to read a path
 * (card 18.12); the cost beside it keeps hundredths.
 *
 * @param n - Screens, rounded to tenths.
 * @returns The words.
 */
export function screensWords(n: number): string {
  const r = Math.round(n * 10) / 10;
  if (!Number.isInteger(r)) return `${costText(r)} экрана`;
  const d = r % 10, h = r % 100;
  const word = d === 1 && h !== 11 ? "экран" : d >= 2 && d <= 4 && (h < 12 || h > 14) ? "экрана" : "экранов";
  return `${r} ${word}`;
}

/**
 * The note «Серия прокрутки — одно действие» beside the protocol of a test run (card 18.12): what closes a series and
 * what it costs, with the pause and the costs of this scenario rather than numbers written into the text.
 *
 * @param costs - `settings.costs` of the scenario.
 * @returns The text under the note's title.
 */
export function scrollSeriesNote(costs: ActionCosts | undefined): string {
  const pause = costText(SCROLL_PAUSE_MS / 1000);
  const series = scrollCost(costs, 0);
  const screen = scrollCost(costs, 1) - series;
  return `Колесо, полоса и клавиши до паузы ${pause} с или до другого действия. `
    + `Цена — ${costText(series)} за серию и ${costText(screen)} за экран пройденного пути`;
}

/** Where a series of scrolling went, as « вниз»; nowhere — back where it began. */
function scrollDirection(axis: "y" | "x", from: number | undefined, to: number): string {
  if (from === undefined || from === to) return "";
  if (axis === "x") return to > from ? " вправо" : " влево";
  return to > from ? " вниз" : " вверх";
}

/** Tags of the console keys (card 17.21): Tab completes, the arrows recall the history. */
const CONSOLE_KEY_TAGS: Partial<Record<string, string>> = {
  Tab: "дополнение",
  ArrowUp: "история",
  ArrowDown: "история",
};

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
  const modeName = (console: string, mode: string) => scenario.consoles.find((c) => c.id === console)?.modes.find((m) => m.id === mode)?.title ?? mode;
  const modeTitle = (console: string, mode: string) => `«${modeName(console, mode)}»`;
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

  return events.map((e, index): ProtocolRow => {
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
      case "focus": {
        // The focus step that scrolled its element pays for the scrolling too: the row shows what the run counted.
        const el = e.scrolled ? scenes.get(e.scene)?.elements?.find((x) => x.id === e.scrolled?.element) : undefined;
        const screens = e.scrolled && el && isScrolling(el) ? e.scrolled.length / frameLength(el) : 0;
        const goesOn = e.scrolled !== undefined && tabScrolled(events, index, e.scrolled.element);
        const words = e.target !== undefined ? `${e.key} → ${targetWords(e.scene, e.target)}` : `${e.key} → фокус снят`;
        return {
          ...base,
          action: screens > 0 ? `${words} · прокрутка ${screensWords(screens)}` : words,
          via: "клавиатура",
          cost: costText(kindCost("focus", costs) + tabScrollCost(costs, screens, goesOn)),
        };
      }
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
        const tag = e.error === "unavailable" ? { text: `нет в режиме ${modeTitle(e.console, e.mode)}`, tone: "error" as const }
          : e.error !== undefined ? { text: CONSOLE_ERROR_WORDS[e.error] ?? "не разобрана", tone: "error" as const }
            : e.next !== undefined ? { text: `${modeName(e.console, e.mode)} → ${modeName(e.console, e.next)}`, tone: "accent" as const }
              : { text: modeName(e.console, e.mode), tone: "neutral" as const };
        return { ...base, action: `Команда: ${e.line}`, tag, via: "клавиатура", cost: fault ? "—" : costText(kindCost("command", costs)) };
      }
      case "answer": {
        if (e.cancelled) return { ...base, action: "Ответ на запрос: отменён", tag: { text: "Ctrl+C", tone: "neutral" }, via: "клавиатура", cost: "—" };
        // A branch with a condition is the answer the prompt waits for; «иначе» (`-1`) is any other.
        const right = typeof e.branch === "number" && e.branch >= 0;
        return {
          ...base,
          action: `Ответ на запрос: ${e.line !== undefined ? `«${e.line}»` : "скрыт"}${e.next !== undefined ? ` → ${modeName(e.console, e.next)}` : ""}`,
          tag: right ? { text: "верный", tone: "success" } : { text: "неверный", tone: "error" },
          via: "клавиатура",
          cost: costText(kindCost("command", costs)),
        };
      }
      case "consolekey": {
        const free = e.key === "Ctrl+L" || e.key === "Ctrl+C";
        const tag = CONSOLE_KEY_TAGS[e.key];
        return {
          ...base,
          action: `Клавиша: ${e.key}`,
          ...(tag ? { tag: { text: tag, tone: "neutral" as const } } : {}),
          via: "клавиатура",
          cost: free ? "—" : costText(kindCost("fieldKey", costs)),
        };
      }
      case "scroll": {
        const el = scenes.get(e.scene)?.elements?.find((x) => x.id === e.element);
        const frame = el && isScrolling(el) ? frameLength(el) : 0;
        const screens = frame > 0 ? e.length / frame : 0;
        return {
          ...base,
          action: `Прокрутка «${e.element}»${scrollDirection(el?.scroll ?? "y", e.from, e.to)}${frame > 0 ? ` · ${screensWords(screens)}` : ""}`,
          tag: { text: "прокрутка", tone: "neutral" },
          via: SCROLL_VIA_WORDS[e.via] ?? "",
          cost: frame > 0 ? costText(scrollCost(costs, screens)) : "—",
        };
      }
    }
  });
}

/** A write of a reaction into an attribute of the system, in the order the run made it. */
export interface AttributeWrite {
  field: string;
  value: FieldValue;
}

/**
 * The writes into attributes of the system — fields without a place on any scene of the device — that each event of a
 * protocol caused. The protocol records inputs only, so the run is replayed through the engine; a protocol that does
 * not replay cleanly yields what replayed up to the break. Only a write that changed the value counts (owner,
 * 2026-12-23): the protocol says what changed in the system, and a line that writes «нет» into «Конфигурация
 * сохранена» after every command would bury the real changes. A text attribute without a value and an empty one are
 * the same.
 *
 * @param events - The protocol.
 * @param scenario - The played device view of the scenario.
 * @param startScene - The scene the run entered first, for the author's run «from the selected scene».
 * @returns The writes by the index of the event that caused them; empty when the scenario has no attributes.
 */
export function attributeWrites(events: readonly SimEvent[], scenario: PlayableScenario, startScene?: string): Map<number, AttributeWrite[]> {
  const out = new Map<number, AttributeWrite[]>();
  const placed = new Set(scenario.scenes.flatMap((s) => (s.fields ?? []).map((f) => f.field)));
  const attributes = new Set(scenario.fields.filter((f) => !placed.has(f.id)).map((f) => f.id));
  if (attributes.size === 0 || events.length === 0) return out;
  replayRun(scenario, { device: scenario.deviceId, events }, {
    ...(startScene !== undefined ? { startScene } : {}),
    onWrite: (index, field, value, before) => {
      if (!attributes.has(field) || sameValue(before, value)) return;
      const list = out.get(index) ?? [];
      list.push({ field, value });
      out.set(index, list);
    },
  });
  return out;
}

/** Is a write no change: the same value, or an empty text where there was none? */
function sameValue(before: FieldValue | undefined, value: FieldValue): boolean {
  return before === value || (before === undefined && value === "");
}

/**
 * Puts a row «Атрибут «…»: …» with «записано» after each event that wrote attributes (card 17.22). The rows of the
 * events keep their order; the inserted rows are no actions — no way, no cost.
 *
 * @param rows - One row per event, in order: the shared rows or the window's rows over them.
 * @param writes - {@link attributeWrites} of the same events.
 * @param scenario - The played device view of the scenario.
 * @returns The rows with the writes.
 */
export function withWriteRows<R extends Pick<ProtocolRow, "t" | "time" | "action" | "via" | "cost">>(
  rows: readonly R[],
  writes: ReadonlyMap<number, AttributeWrite[]>,
  scenario: PlayableScenario,
): Array<R | ProtocolRow> {
  if (writes.size === 0) return [...rows];
  const fields = new Map<string, FieldDef>(scenario.fields.map((f) => [f.id, f]));
  const words = (w: AttributeWrite): string => {
    const def = fields.get(w.field);
    if (def?.kind === "check") return w.value === true || w.value === "true" ? "да" : "нет";
    return fieldValueWords(def, typeof w.value === "string" ? w.value : String(w.value));
  };
  return rows.flatMap((r, i): Array<R | ProtocolRow> => [
    r,
    ...(writes.get(i) ?? []).map((w): ProtocolRow => ({
      t: r.t,
      time: r.time,
      action: `Атрибут «${fields.get(w.field)?.title ?? w.field}»: ${words(w)}`,
      tag: { text: "записано", tone: "success" },
      via: "",
      cost: "",
    })),
  ]);
}
