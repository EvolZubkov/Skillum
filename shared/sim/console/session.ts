/**
 * @module shared/sim/console/session
 *
 * The state of one console in a run (`docs/specs/sim-scenario/exchange-format.md`, section 3.9, decisions 140, 143):
 * the current mode, the screen, the history of lines, the open prompt. One per console for the whole run: a scene
 * where the same console stands shows the same screen in the same mode. The engine (`../engine`) owns the run and
 * decides what a line does; this module keeps the console's own bookkeeping and finds the command of a mode.
 *
 * - The screen accumulates: a change of mode or scene does not clear it, only Ctrl+L and `clear` of the console do;
 *   it keeps the last {@link MAX_CONSOLE_LINES} lines.
 * - The history keeps the command lines sent at the prompt (answers to prompts are not commands); ↑ and ↓ walk it,
 *   a new line puts the cursor past the end.
 *
 * Pure and framework-free.
 */
import type { AskDef, ConsoleDef, ConsoleMode, ConsoleModeCommand } from "../contract";
import { MAX_CONSOLE_LINES } from "../limits";

/** A line of the screen: output, error output, or an input line (the prompt and what was typed). */
export interface ScreenLine {
  kind: "out" | "err" | "input";
  /** Output: the text with markup; input: what was typed (empty for a secret answer). */
  text: string;
  /** Input only: the prompt it was typed at. */
  prompt?: string;
}

/** What a console reaction reads: the console and the parsed line of the command it belongs to. */
export interface ConsoleContext {
  console: string;
  /** Values of arguments and flags of the line, by id — `{{arg.<id>}}`. */
  values?: ReadonlyMap<string, string>;
  /** Flags given. */
  flags?: ReadonlySet<string>;
  /** The line as typed. */
  line?: string;
  /** The number of the line in the run: Ctrl+C stops the output of the last one. */
  seq: number;
}

/** An open prompt. */
export interface OpenAsk {
  def: AskDef;
  ctx: ConsoleContext;
  /** Who asked, for the protocol of a `fail` in its branches. */
  source: string;
}

/** The state of a console in a run. */
export interface ConsoleSession {
  readonly def: ConsoleDef;
  mode: string;
  screen: ScreenLine[];
  history: string[];
  /** Position of ↑ and ↓ in the history; `history.length` — past the end. */
  cursor: number;
  ask: OpenAsk | null;
  /** Has the console appeared in the run (its banner printed)? */
  shown: boolean;
  /** The input of the last Tab press without a single match: the second Tab on it prints the list. */
  lastTab: string | null;
}

/**
 * The start state of a console: the start mode, an empty screen and history.
 *
 * @param def - The console.
 * @returns Its session.
 */
export function createSession(def: ConsoleDef): ConsoleSession {
  const start = def.modes.find((m) => m.start) ?? def.modes[0];
  return { def, mode: start?.id ?? "", screen: [], history: [], cursor: 0, ask: null, shown: false, lastTab: null };
}

/** Keep the screen within its limit. */
function trim(s: ConsoleSession): void {
  if (s.screen.length > MAX_CONSOLE_LINES) s.screen.splice(0, s.screen.length - MAX_CONSOLE_LINES);
}

/**
 * Put output on the screen, a line per line of the text.
 *
 * @param s - The session.
 * @param kind - The stream.
 * @param text - The text, after substitution.
 */
export function printLines(s: ConsoleSession, kind: "out" | "err", text: string): void {
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) s.screen.push({ kind, text: line });
  trim(s);
}

/**
 * Put an input line on the screen.
 *
 * @param s - The session.
 * @param prompt - The prompt it was typed at.
 * @param typed - What was typed; empty for a secret answer.
 */
export function echoInput(s: ConsoleSession, prompt: string, typed: string): void {
  s.screen.push({ kind: "input", prompt, text: typed });
  trim(s);
}

/**
 * Remember a command line in the history and put the cursor past the end.
 *
 * @param s - The session.
 * @param line - The line as typed.
 */
export function remember(s: ConsoleSession, line: string): void {
  s.history.push(line);
  s.cursor = s.history.length;
}

/**
 * Walk the history: ↑ — an older line, ↓ — a newer one; past the newest — an empty line.
 *
 * @param s - The session.
 * @param back - ↑.
 * @returns The line to put in the input.
 */
export function recall(s: ConsoleSession, back: boolean): string {
  if (!s.history.length) return "";
  s.cursor = Math.max(0, Math.min(s.history.length, s.cursor + (back ? -1 : 1)));
  return s.history[s.cursor] ?? "";
}

/**
 * A mode of the console.
 *
 * @param def - The console.
 * @param id - The mode.
 * @returns The mode, or `undefined`.
 */
export function modeOf(def: ConsoleDef, id: string): ConsoleMode | undefined {
  return def.modes.find((m) => m.id === id);
}

/**
 * The command of a mode that runs a dictionary command (step 3 of the parse): in the mode, then in `everywhere`;
 * for a subcommand the subcommand itself first, then the command it belongs to.
 *
 * @param def - The console.
 * @param mode - The current mode.
 * @param address - The dictionary address of the parsed command: `<command>/<subcommand>`.
 * @returns The command of the mode, or `null` — unavailable here.
 */
export function modeCommand(def: ConsoleDef, mode: string, address: string): ConsoleModeCommand | null {
  const own = modeOf(def, mode)?.commands ?? [];
  const every = def.everywhere ?? [];
  const parts = address.split("/");
  for (let n = parts.length; n > 0; n -= 1) {
    const a = parts.slice(0, n).join("/");
    const found = own.find((c) => c.command === a) ?? every.find((c) => c.command === a);
    if (found) return found;
  }
  return null;
}
