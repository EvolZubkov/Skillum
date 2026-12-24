/**
 * @module features/sim-editor/console/dict-model
 * @description What the view «Словарь» of a console shows (stage К2, task 7; cards 17.7, 17.8), read from the scenario
 * every time. A row is a command of the dictionary as it is typed — its syntax the way the player's help writes it —
 * with its description and «Где действует и что делает»: one line per scope, the mode or «Во всех режимах» and what
 * the command does there — «на месте» or «переход в «X»», then what it writes, prints, asks or clears. A scope is the
 * same mode command the graph draws as an arrow or a command on the spot (card 17.7), so both views read one source.
 *
 * A command that acts nowhere gets the warning of the checks: the participant always falls into the trap. A command
 * whose subcommands carry the scopes is not a row of its own: its subcommands are. A subcommand without its own scope
 * acts where its command does.
 *
 * Pure and framework-free.
 */
import type { ConsoleDef, ConsoleModeCommand, Scenario } from "@shared/sim/contract";
import { allEffects, commandAt, commandPaths, commandText, modeTargets, type ScopeAt } from "../document/consoles";
import { commandHelp } from "./console-model";
import { commandFacts } from "./graph-model";

/** The title of the scope «Во всех режимах». */
export const EVERYWHERE_TITLE = "Во всех режимах";

/** What a command that acts nowhere says (exchange-format.md, 11: the same warning as the checks). */
export const NOWHERE = "нигде — участник всегда попадёт в ловушку";

/** The caption under «Где действует» (card 17.8). */
export const SCOPES_CAPTION = "Область действия — режим, где команда доступна, и меняет ли она там режим. Добавленная здесь, она появляется на графе стрелкой или командой на месте; условия и реакции правятся на графе. В режиме без области действия команда попадает в ловушку неопределённых";

/** Why a mode is disabled in «Добавить область действия»: a second scope in a mode differs by conditions — on the graph. */
export const SCOPE_HELD = "уже есть";

/** One scope of a command. */
export interface ScopeLine {
  at: ScopeAt;
  /** A key unique in the row. */
  key: string;
  /** The mode title or «Во всех режимах». */
  title: string;
  /** «на месте», «переход в «X»», then what else the command does. */
  does: string;
  /** The modes the command leads into there. */
  targets: string[];
}

/** A row of the view «Словарь». */
export interface DictTableRow {
  /** The address: `<command>` or `<command>/<subcommand>`. */
  path: string;
  /** The usage without the word «Использование»: `interface <имя>`. */
  syntax: string;
  summary: string;
  pattern: boolean;
  scopes: ScopeLine[];
  /** A subcommand without its own scope: the command whose scopes it shares. */
  via?: string;
}

/**
 * The title of a scope.
 *
 * @param c - The console.
 * @param at - The mode or `everywhere`.
 * @returns The mode title, or «Во всех режимах».
 */
export function scopeTitle(c: ConsoleDef, at: ScopeAt): string {
  if (typeof at !== "string") return EVERYWHERE_TITLE;
  return c.modes.find((m) => m.id === at)?.title || at;
}

/**
 * What a mode command does (card 17.7): «на месте» or «переход в «X»», then «пишет: …», «выводит текст», «спрашивает
 * пароль» or «спрашивает», «очищает экран».
 *
 * @param s - The scenario.
 * @param c - The console.
 * @param mc - The mode command.
 * @returns The text.
 */
export function scopeDoes(s: Scenario, c: ConsoleDef, mc: ConsoleModeCommand): string {
  const targets = modeTargets(c, mc);
  const parts = [targets.length ? `переход в ${targets.map((id) => `«${scopeTitle(c, id)}»`).join(", ")}` : "на месте"];
  const f = commandFacts(s, c, mc);
  if (f.writes.length) parts.push(`пишет: ${f.writes.join(", ")}`);
  if (f.prints) parts.push("выводит текст");
  if (f.asks) parts.push(allEffects(mc).some((e) => "ask" in e && e.ask.secret) ? "спрашивает пароль" : "спрашивает");
  if (f.clears) parts.push("очищает экран");
  return parts.join(" · ");
}

/**
 * The scopes of one address: the modes in graph order, then «Во всех режимах».
 *
 * @param s - The scenario.
 * @param c - The console.
 * @param path - The address.
 * @returns The lines.
 */
export function scopeLines(s: Scenario, c: ConsoleDef, path: string): ScopeLine[] {
  const out: ScopeLine[] = [];
  for (const m of c.modes) {
    const mc = m.commands?.find((x) => x.command === path);
    if (mc) out.push({ at: m.id, key: m.id, title: scopeTitle(c, m.id), does: scopeDoes(s, c, mc), targets: modeTargets(c, mc) });
  }
  const every = c.everywhere?.find((x) => x.command === path);
  if (every) out.push({ at: { everywhere: true }, key: "*", title: EVERYWHERE_TITLE, does: scopeDoes(s, c, every), targets: modeTargets(c, every) });
  return out;
}

/**
 * The usage of a command without the word «Использование», the way the player's help writes it.
 *
 * @param s - The scenario.
 * @param c - The console.
 * @param path - The address.
 * @returns The syntax, or the command as typed when there is no help.
 */
export function usageText(s: Scenario, c: ConsoleDef, path: string): string {
  const help = commandHelp(s, c, path);
  const cmd = commandAt(c, path);
  const line = help[cmd?.summary?.trim() ? 1 : 0];
  const i = line?.indexOf(": ") ?? -1;
  return line && i >= 0 ? line.slice(i + 2) : commandText(c, path);
}

/**
 * The rows of the view «Словарь»: every address in dictionary order, those the search finds by the syntax, other
 * names or the description.
 *
 * @param s - The scenario.
 * @param c - The console.
 * @param query - The search.
 * @returns The rows.
 */
export function dictTable(s: Scenario, c: ConsoleDef, query = ""): DictTableRow[] {
  const q = query.trim().toLowerCase();
  const rows: DictTableRow[] = [];
  for (const path of commandPaths(c)) {
    const cmd = commandAt(c, path);
    if (!cmd) continue;
    const scopes = scopeLines(s, c, path);
    const [top, sub] = path.split("/");
    const subs = sub === undefined ? (cmd.sub ?? []).map((x) => `${top}/${x.id}`) : [];
    // A command whose subcommands carry the scopes is read through them.
    if (!scopes.length && subs.some((x) => scopeLines(s, c, x).length)) continue;
    const via = sub !== undefined && !scopes.length && scopeLines(s, c, top).length ? commandText(c, top) : undefined;
    const row: DictTableRow = { path, syntax: usageText(s, c, path), summary: cmd.summary?.trim() ?? "", pattern: cmd.pattern !== undefined, scopes, ...(via ? { via } : {}) };
    const top0 = sub === undefined ? cmd : commandAt(c, top);
    const hay = [row.syntax, row.summary, ...(top0?.aliases ?? [])].join("\n").toLowerCase();
    if (!q || hay.includes(q)) rows.push(row);
  }
  return rows;
}

/**
 * The counter over the table (card 17.7): «команд 17 · режимов 4».
 *
 * @param s - The scenario.
 * @param c - The console.
 * @returns The text.
 */
export function dictCounter(s: Scenario, c: ConsoleDef): string {
  return `команд ${dictTable(s, c).length} · режимов ${c.modes.length}`;
}
