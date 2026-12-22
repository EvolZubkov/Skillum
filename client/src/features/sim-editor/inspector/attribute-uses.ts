/**
 * @module features/sim-editor/inspector/attribute-uses
 * @description Who writes a system attribute and who reads it (stage К2, task 8; card 17.11; exchange-format.md,
 * section 3.5). An attribute is a field with no place on a scene, so the references are those of a field
 * (`document/references`): the reactions «Вписать значение» and «Очистить», the answer of a prompt and the captures of a
 * dictionary command write it; conditions of branches, traps, milestones and goal checks read it. The substitutions
 * `{{<id>}}` read it too: in the prompts of a console and its modes, in the output `print`, in the text of a prompt and
 * in the value of «Вписать значение» of the console reactions.
 *
 * Every use carries the selection a click on it opens. Pure, so the lists are tested without rendering.
 */
import type { ConsoleDef, Effect, Reactions, Scenario } from "@shared/sim/contract";
import { allEffects, commandText, consoleOf, modeTargets, scopeCommands } from "../document/consoles";
import { goalCheckName } from "../document/goal";
import { referencesTo, type Reference } from "../document/references";
import type { Selection } from "../document/selection";
import type { SceneEvent } from "../document/reactions";
import { eventSelection } from "../reactions/reactions-model";
import { plural } from "../window/save-status";
import { eventTitle } from "./reaction-text";

/** The caption under the uses of an attribute (card 17.11). */
export const ATTRIBUTE_CAPTION = "Атрибут — поле без места на сцене: участник не видит его прямо, только через вывод команд. Пишет последняя команда, цель проверяет значение в момент проверки";

/** The hint of «Значение в начале прогона». */
export const INITIAL_HINT = "Так система выглядит до первой команды участника";

/** What kind of reading a use is: the subtitle of «Кто читает» joins them. */
export type ReadKind = "вывод" | "приглашение" | "вопрос" | "значение" | "условие" | "цель" | "веха" | "ловушка";

/** One use of an attribute. */
export interface AttributeUse {
  key: string;
  icon: string;
  title: string;
  /** The title is a command as typed: shown in the monospace font. */
  mono: boolean;
  caption: string;
  /** What a click opens. */
  go: Selection;
  /** For a reader: what kind of reading it is. */
  read?: ReadKind;
  /** For a writer: a command of a console. */
  command?: boolean;
}

/** The writers and the readers of an attribute. */
export interface AttributeUses {
  writers: AttributeUse[];
  readers: AttributeUse[];
}

/** The mode of a console as a caption. */
const modeName = (c: ConsoleDef | undefined, mode: string | undefined) =>
  (mode === undefined ? "во всех режимах" : `в «${c?.modes.find((m) => m.id === mode)?.title || mode}»`);

/** The selection of a mode command: its arrow when it moves the session, else the command on the spot. */
function scopeSel(c: ConsoleDef | undefined, console: string, mode: string | undefined, command: string): Selection {
  const mc = c && scopeCommands(c, mode ?? { everywhere: true })?.find((x) => x.command === command);
  const to = c && mc ? modeTargets(c, mc)[0] : undefined;
  return { kind: "consoleScope", console, command, ...(mode !== undefined ? { mode } : {}), ...(to !== undefined ? { to } : {}) };
}

/** Does a reference write the field? */
function writes(r: Reference, field: string): boolean {
  return Boolean(r.askField || r.captures || r.removed?.some((e) => ("set" in e && e.set === field) || ("clear" in e && e.clear === field)));
}

/**
 * Where a reference is, as a row: the title, the caption and what a click opens.
 *
 * @param s - The scenario.
 * @param r - The reference.
 * @param writer - The row of «Кто пишет».
 * @returns The row without its key, or `null` for the description of the field itself.
 */
function placeRow(s: Scenario, r: Reference, writer: boolean): Omit<AttributeUse, "key"> | null {
  const w = r.where;
  switch (w.kind) {
    case "consoleCommand": {
      const c = consoleOf(s, w.console);
      return {
        icon: writer ? "pen-line" : "funnel", title: c ? commandText(c, w.command) : w.command, mono: true, command: true,
        caption: writer ? modeName(c, w.mode) : `условие ${modeName(c, w.mode)}`, go: scopeSel(c, w.console, w.mode, w.command), read: "условие",
      };
    }
    case "consoleTrap": {
      const c = consoleOf(s, w.console);
      return {
        icon: writer ? "pen-line" : "funnel", title: "Недоступная команда", mono: false, caption: modeName(c, w.mode),
        go: { kind: "console", console: w.console, mode: w.mode }, read: "условие",
      };
    }
    case "consoleDict": {
      const c = consoleOf(s, w.console);
      return {
        icon: "pen-line", title: c ? commandText(c, w.command) : w.command, mono: true, command: true, caption: "захват аргумента",
        go: { kind: "consoleCommand", console: w.console, command: w.command },
      };
    }
    case "event": {
      const scene = s.variants.find((v) => v.id === w.device)?.scenes.find((x) => x.id === w.scene);
      const ev = w.event as SceneEvent;
      return {
        icon: writer ? "pen-line" : "funnel", title: eventTitle(s, w.device, w.scene, ev), mono: false,
        caption: `${writer ? "" : "условие "}на сцене «${scene?.title ?? w.scene}»`, go: eventSelection(w.device, w.scene, ev), read: "условие",
      };
    }
    case "menu":
      return { icon: writer ? "pen-line" : "funnel", title: `Меню «${s.menus?.find((m) => m.id === w.menu)?.title ?? w.menu}»`, mono: false, caption: w.item ? `пункт «${w.item}»` : "закрытие", go: { kind: "menu", menu: w.menu }, read: "условие" };
    case "goalCheck":
      return { icon: "target", title: "Цель", mono: false, caption: goalCheckName(s, s.goal!.checks[w.index], w.index), go: { kind: "goalCheck", index: w.index }, read: "цель" };
    case "milestone": {
      const route = s.variants.find((v) => v.id === w.device)?.routes?.find((x) => x.id === w.route);
      return { icon: "flag", title: `Веха маршрута «${route?.title ?? w.route}»`, mono: false, caption: "", go: { kind: "milestone", device: w.device, route: w.route, milestone: w.milestone }, read: "веха" };
    }
    case "trap": {
      const route = s.variants.find((v) => v.id === w.device)?.routes?.find((x) => x.id === w.route);
      return { icon: "triangle-alert", title: `Ловушка маршрута «${route?.title ?? w.route}»`, mono: false, caption: "", go: { kind: "route", device: w.device, route: w.route }, read: "ловушка" };
    }
    default:
      return null;
  }
}

/**
 * The substitutions `{{<field>}}` of one console: its prompt and those of its modes, then the texts of the reactions
 * of its mode commands, of «Во всех режимах» and of the traps — output, the text of a prompt, the value of «Вписать».
 *
 * @param s - The scenario.
 * @param c - The console.
 * @param field - The field id.
 * @returns The readers.
 */
function templateReaders(s: Scenario, c: ConsoleDef, field: string): Omit<AttributeUse, "key">[] {
  const mark = `{{${field}}}`;
  const out: Omit<AttributeUse, "key">[] = [];
  if (c.prompt?.includes(mark)) out.push({ icon: "square-terminal", title: "Приглашение консоли", mono: false, caption: c.title ?? c.id, go: { kind: "console", console: c.id }, read: "приглашение" });
  for (const m of c.modes) {
    if (m.prompt?.includes(mark)) out.push({ icon: "square-terminal", title: "Приглашение", mono: false, caption: `режим «${m.title || m.id}»`, go: { kind: "console", console: c.id, mode: m.id }, read: "приглашение" });
  }
  const texts = (e: Effect): ReadKind | null => {
    if ("print" in e && e.print.includes(mark)) return "вывод";
    if ("ask" in e && e.ask.text.includes(mark)) return "вопрос";
    if ("set" in e && typeof e.value === "string" && e.value.includes(mark)) return "значение";
    return null;
  };
  const CAPTION: Record<string, string> = { вывод: "вывод", вопрос: "вопрос", значение: "значение «Вписать»" };
  const scan = (r: Reactions, mode: string | undefined, title: string, mono: boolean, go: Selection) => {
    const kinds = [...new Set(allEffects(r).map(texts).filter((x): x is ReadKind => x !== null))];
    for (const k of kinds) out.push({ icon: "text", title, mono, caption: `${CAPTION[k]} ${modeName(c, mode)}`, go, read: k });
  };
  for (const m of c.modes) {
    for (const mc of m.commands ?? []) scan(mc, m.id, commandText(c, mc.command), true, scopeSel(c, c.id, m.id, mc.command));
    if (m.unavailable) scan({ otherwise: m.unavailable.effects }, m.id, "Недоступная команда", false, { kind: "console", console: c.id, mode: m.id });
  }
  for (const mc of c.everywhere ?? []) scan(mc, undefined, commandText(c, mc.command), true, scopeSel(c, c.id, undefined, mc.command));
  return out;
}

/**
 * Who writes an attribute and who reads it (card 17.11).
 *
 * @param s - The scenario.
 * @param field - The field id.
 * @returns The writers and the readers, once each.
 */
export function attributeUses(s: Scenario, field: string): AttributeUses {
  const writers: AttributeUse[] = [];
  const readers: AttributeUse[] = [];
  const push = (list: AttributeUse[], row: Omit<AttributeUse, "key"> | null) => {
    if (!row) return;
    const key = `${JSON.stringify(row.go)}|${row.caption}|${row.read ?? ""}`;
    if (!list.some((x) => x.key === key)) list.push({ ...row, key });
  };
  for (const r of referencesTo(s, { kind: "field", field })) {
    const row = writes(r, field) ? placeRow(s, r, true) : null;
    if (row) push(writers, { ...row, read: undefined });
    if (r.condition) push(readers, placeRow(s, r, false));
  }
  for (const c of s.consoles ?? []) for (const row of templateReaders(s, c, field)) push(readers, row);
  return { writers, readers };
}

/**
 * The subtitle of «Кто пишет»: «1 команда» when only commands write, else «2 места»; «никто».
 *
 * @param list - The writers.
 * @returns The text.
 */
export function writersSubtitle(list: AttributeUse[]): string {
  if (!list.length) return "никто";
  return list.every((x) => x.command) ? plural(list.length, ["команда", "команды", "команд"]) : plural(list.length, ["место", "места", "мест"]);
}

/**
 * The subtitle of «Кто читает»: the kinds of reading, «вывод и цель»; «никто».
 *
 * @param list - The readers.
 * @returns The text.
 */
export function readersSubtitle(list: AttributeUse[]): string {
  const kinds = [...new Set(list.map((x) => x.read).filter((x): x is ReadKind => x !== undefined))];
  if (!kinds.length) return "никто";
  return kinds.length === 1 ? kinds[0] : `${kinds.slice(0, -1).join(", ")} и ${kinds[kinds.length - 1]}`;
}
