/**
 * @module shared/sim/console/parse
 *
 * Parsing a console line the way a shell does (`docs/specs/sim-scenario/exchange-format.md`, section 3.9,
 * decision 129). Ported from the owner's `ArgParser` (botapp-service, `commands/executor/arg_parser.js`) and
 * reworked for the scenario format:
 *
 * - words are split as in a shell: quotes `"…"` and `'…'`, `\` before a character;
 * - the first word is a command name or alias, then subcommands while a word names one; case per
 *   `caseSensitive`;
 * - the command is looked up in the current mode BEFORE its syntax is checked (step 3): a command the mode does
 *   not offer is `unavailable`, its usage is not printed;
 * - short flags cluster (`-la` is `-l -a`), a flag with a value takes the rest of the cluster or the next word,
 *   a long flag takes `=value` or the next word; a lone `--` ends the flags;
 * - the remaining words are positional arguments in order, `rest` takes the rest of the line;
 * - required items, `choices`, PRD-57 rules and `conflicts` are checked in that order, the first error stops;
 * - a command with `pattern` is matched as a whole line instead, named groups are captured.
 *
 * Nothing here throws on a participant's line: every outcome is a value with an error code, and the message the
 * player prints in the scenario's language. Declarations carry no functions (unlike `ArgParser`): validation is a
 * PRD-57 rule, «required with a subcommand» is a list of subcommand ids.
 *
 * Pure and framework-free.
 */
import { checkRuleSet } from "@shared/answer-check";
import type { ConsoleArg, ConsoleCommand, ConsoleDef, ConsoleError, ConsoleFlag, ConsoleRequired } from "../contract";
import { consoleText, type ConsoleLanguage } from "./messages";
import { normalizeLine, quoteWord } from "./normalize";

/** A word of the line: its text, and whether any part of it was quoted. */
export interface Word {
  text: string;
  quoted: boolean;
}

/**
 * Split a line into words as a shell does: whitespace separates, `"…"` and `'…'` group, `\` takes the next
 * character as is (inside double quotes only before `"` and `\`). An unclosed quote closes at the end of the line.
 *
 * @param line - The line as typed.
 * @returns The words.
 */
export function splitWords(line: string): Word[] {
  const words: Word[] = [];
  let text = "";
  let quoted = false;
  let started = false;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote === "'") {
      if (ch === "'") quote = null;
      else text += ch;
      continue;
    }
    if (quote === '"') {
      if (ch === '"') quote = null;
      else if (ch === "\\" && (line[i + 1] === '"' || line[i + 1] === "\\")) text += line[++i];
      else text += ch;
      continue;
    }
    if (ch === "\\" && i + 1 < line.length) {
      text += line[++i];
      started = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      quoted = true;
      started = true;
      continue;
    }
    if (/\s/u.test(ch)) {
      if (started) words.push({ text, quoted });
      text = "";
      quoted = false;
      started = false;
      continue;
    }
    text += ch;
    started = true;
  }
  if (started) words.push({ text, quoted });
  return words;
}

/** The chain of a parsed command: the command, then its subcommands. */
export interface CommandChain {
  /** The command and the subcommands in order. */
  path: ConsoleCommand[];
  /** The dictionary address: `<command>/<subcommand>/…` by ids. */
  address: string;
  /** How many words of the line the names took. */
  nameWords: number;
}

/** A word that is a flag, as in the owner's ArgParser: a dash or two, then a letter or a digit; or a lone `--`. */
const FLAG_WORD = /^(?:--?[\p{L}\p{N}]|--$)/u;

const same = (a: string, b: string, caseSensitive: boolean) => (caseSensitive ? a === b : a.toLowerCase() === b.toLowerCase());

/** Does a command answer to a word by its name or an alias? */
function names(cmd: ConsoleCommand, word: string, caseSensitive: boolean): boolean {
  return same(cmd.name, word, caseSensitive) || (cmd.aliases ?? []).some((a) => same(a, word, caseSensitive));
}

/**
 * Find the command a line names: the first word, then subcommands while a word names one (step 2).
 *
 * @param def - The console.
 * @param words - The words of the line.
 * @returns The chain, or `null` when the first word names no command.
 */
export function commandChain(def: ConsoleDef, words: readonly Word[]): CommandChain | null {
  const cs = def.caseSensitive !== false;
  const first = words[0];
  const top = first ? (def.commands ?? []).find((c) => names(c, first.text, cs)) : undefined;
  if (!top) return null;
  const path = [top];
  let i = 1;
  for (; i < words.length; i += 1) {
    const sub = (path[path.length - 1].sub ?? []).find((c) => names(c, words[i].text, cs));
    if (!sub) break;
    path.push(sub);
  }
  return { path, address: path.map((c) => c.id).join("/"), nameWords: i };
}

/** A line that parsed: what the command's branches and captures read. */
export interface ParsedLine {
  ok: true;
  /** The dictionary address of the command. */
  command: string;
  /** The address of the mode's entry that runs it: the command itself or the command it is a subcommand of. */
  entry: string;
  /** Ids of the flags given. */
  flags: Set<string>;
  /** Values of arguments and of flags with a value, by id. */
  values: Map<string, string>;
  /** Values to write into fields and attributes, in order: `[field, value]`. */
  captures: [string, string][];
  /** The normalized form of the line (module `./normalize`). */
  normalized: string;
}

/** A line that did not parse. */
export interface FailedLine {
  ok: false;
  error: ConsoleError;
  /** The dictionary address, when the command was recognised. */
  command?: string;
  /** What the player prints, line by line, on the `err` stream: the message and, where due, the usage. */
  output: string[];
  /** The line normalized as far as it parsed ({@link normalizeUnparsed}): what analytics groups wrong lines by. */
  normalized: string;
}

/** The outcome of parsing a line. */
export type LineParse = ParsedLine | FailedLine;

/** Options of {@link parseLine}. */
export interface ParseOptions {
  /**
   * The mode's entry that runs a dictionary command (step 3): its address, or the address of the command it is a
   * subcommand of, or `null` — unavailable here. Absent — every command is available as itself.
   */
  resolve?: (address: string) => string | null;
  /** The scenario's language for the player's messages. */
  language?: ConsoleLanguage;
}

/**
 * Parse a console line against the console's dictionary.
 *
 * An empty line is not a command: the caller does not parse it.
 *
 * @param def - The console.
 * @param line - The line as typed.
 * @param options - Mode lookup and language.
 * @returns The parsed line, or the error with what the player prints.
 */
export function parseLine(def: ConsoleDef, line: string, options: ParseOptions = {}): LineParse {
  const r = parseWords(def, line, options);
  return r.ok ? r : { ...r, normalized: normalizeUnparsed(def, line) };
}

/** A failure before its normalized form is added by {@link parseLine}. */
type Failure = Omit<FailedLine, "normalized">;

/** The body of {@link parseLine}. */
function parseWords(def: ConsoleDef, line: string, options: ParseOptions): ParsedLine | Failure {
  const lang = options.language ?? "ru";
  const words = splitWords(line);
  const chain = commandChain(def, words);
  if (!chain) return { ok: false, error: "unknown", output: [consoleText(lang, "unknown", { word: words[0]?.text ?? line.trim() })] };

  const entry = options.resolve ? options.resolve(chain.address) : chain.address;
  const cmd = chain.path[chain.path.length - 1];
  const named = chain.path.map((c) => c.name).join(" ");
  if (entry === null) {
    return { ok: false, error: "unavailable", command: chain.address, output: [def.unavailable ?? consoleText(lang, "unavailable", { command: named })] };
  }

  const usage = () => usageLines(chain.path, lang);
  const fail = (error: ConsoleError, message: string, withUsage: boolean): Failure => ({
    ok: false, error, command: chain.address, output: withUsage ? [message, ...usage()] : [message],
  });

  if (cmd.pattern !== undefined) return parsePattern(def, cmd, chain, entry, line, fail, lang, named);

  const cs = def.caseSensitive !== false;
  // Flags of the chain: the subcommand's first, then its command's — `git --version` and `git commit -m`.
  const flagDefs = [...chain.path].reverse().flatMap((c) => c.flags ?? []);
  const byShort = (ch: string) => flagDefs.find((f) => f.short !== undefined && same(f.short, ch, cs));
  const byLong = (w: string) => flagDefs.find((f) => f.long !== undefined && same(f.long, w, cs));
  const flagName = (f: ConsoleFlag) => (f.short !== undefined ? `-${f.short}` : `--${f.long}`);

  const flags = new Set<string>();
  const values = new Map<string, string>();
  const positionals: string[] = [];
  const rest = words.slice(chain.nameWords);
  let flagsEnded = false;

  for (let i = 0; i < rest.length; i += 1) {
    const w = rest[i].text;
    if (flagsEnded || !FLAG_WORD.test(w)) {
      positionals.push(w);
      continue;
    }
    if (w === "--") {
      flagsEnded = true;
      continue;
    }
    if (w.startsWith("--")) {
      const eq = w.indexOf("=");
      const name = eq < 0 ? w.slice(2) : w.slice(2, eq);
      const f = byLong(name);
      if (!f) return fail("unknownFlag", consoleText(lang, "unknownFlag", { command: named, flag: `--${name}` }), true);
      if (!f.value) {
        if (eq >= 0) return fail("unknownFlag", consoleText(lang, "flagNoValue", { command: named, flag: `--${name}` }), true);
        flags.add(f.id);
        continue;
      }
      let value: string | undefined = eq >= 0 ? w.slice(eq + 1) : rest[i + 1]?.text;
      if (eq < 0) {
        if (value === undefined) return fail("missingArg", consoleText(lang, "flagNeedsValue", { command: named, flag: `--${name}` }), true);
        i += 1;
      }
      value = value ?? "";
      flags.add(f.id);
      values.set(f.id, value);
      continue;
    }
    // A cluster of short flags: `-la`, `-n5`, `-n 5`.
    for (let j = 1; j < w.length; j += 1) {
      const f = byShort(w[j]);
      if (!f) return fail("unknownFlag", consoleText(lang, "unknownFlag", { command: named, flag: `-${w[j]}` }), true);
      flags.add(f.id);
      if (!f.value) continue;
      const tail = w.slice(j + 1);
      if (tail) values.set(f.id, tail);
      else {
        const next = rest[i + 1]?.text;
        if (next === undefined) return fail("missingArg", consoleText(lang, "flagNeedsValue", { command: named, flag: `-${w[j]}` }), true);
        values.set(f.id, next);
        i += 1;
      }
      break;
    }
  }

  // Positional arguments in order; `rest` takes what is left.
  const argDefs = cmd.args ?? [];
  let k = 0;
  for (const a of argDefs) {
    if (a.rest) {
      if (k < positionals.length) values.set(a.id, positionals.slice(k).join(" "));
      k = positionals.length;
      break;
    }
    if (k < positionals.length) values.set(a.id, positionals[k]);
    k += 1;
  }
  // Words past the last argument are ignored, as the owner's ArgParser does (open question (a), plan section 5.2).

  // Required items, then choices, then rules, then conflicts — the first error stops (step 6).
  const ids = new Set(chain.path.map((c) => c.id));
  for (const f of flagDefs) {
    if (needed(f.required, ids) && !flags.has(f.id)) return fail("missingArg", consoleText(lang, "flagRequired", { command: named, flag: flagName(f) }), true);
  }
  for (const a of argDefs) {
    if (needed(a.required, ids) && !values.has(a.id)) return fail("missingArg", consoleText(lang, "argRequired", { command: named, arg: argTitle(a) }), true);
  }
  for (const f of flagDefs) {
    const v = values.get(f.id);
    if (v !== undefined && f.choices && !f.choices.includes(v)) {
      return fail("badChoice", consoleText(lang, "badChoice", { command: named, flag: flagName(f), value: v, choices: f.choices.join(", ") }), true);
    }
  }
  for (const f of flagDefs) {
    const v = values.get(f.id);
    if (v !== undefined && f.rule && !checkRuleSet(f.rule, v).passed) {
      return fail("ruleFailed", consoleText(lang, "ruleFailed", { command: named, value: v, what: flagName(f) }), true);
    }
  }
  for (const a of argDefs) {
    const v = values.get(a.id);
    if (v !== undefined && a.rule && !checkRuleSet(a.rule, v).passed) {
      return fail("ruleFailed", consoleText(lang, "ruleFailed", { command: named, value: v, what: argTitle(a) }), true);
    }
  }
  for (const [x, y] of cmd.conflicts ?? []) {
    if (flags.has(x) && flags.has(y)) {
      const fx = flagDefs.find((f) => f.id === x);
      const fy = flagDefs.find((f) => f.id === y);
      return fail("conflict", consoleText(lang, "conflict", { command: named, a: fx ? flagName(fx) : x, b: fy ? flagName(fy) : y }), true);
    }
  }

  const captures: [string, string][] = [];
  for (const a of argDefs) {
    const v = values.get(a.id);
    if (a.capture !== undefined && v !== undefined) captures.push([a.capture, v]);
  }
  const parsed: ParsedLine = { ok: true, command: chain.address, entry, flags, values, captures, normalized: "" };
  parsed.normalized = normalizeLine(def, chain, parsed, line);
  return parsed;
}

/** Is a flag or an argument required with this chain of commands? */
function needed(required: ConsoleRequired | undefined, chain: ReadonlySet<string>): boolean {
  if (required === undefined || required === false) return false;
  if (required === true) return true;
  return required.some((id) => chain.has(id));
}

/** The name of an argument in usage and messages: its title, or `<id>`. */
function argTitle(a: ConsoleArg): string {
  return a.title?.trim() || `<${a.id}>`;
}

/** A command with `pattern`: the whole line against the expression, named groups captured. */
function parsePattern(
  def: ConsoleDef, cmd: ConsoleCommand, chain: CommandChain, entry: string, line: string,
  fail: (error: ConsoleError, message: string, withUsage: boolean) => Failure, lang: ConsoleLanguage, named: string,
): ParsedLine | Failure {
  let match: RegExpExecArray | null = null;
  try {
    match = new RegExp(`^(?:${cmd.pattern})$`, def.caseSensitive === false ? "iu" : "u").exec(line.trim());
  } catch {
    match = null;
  }
  if (!match) return fail("ruleFailed", consoleText(lang, "patternFailed", { command: named }), true);
  const values = new Map<string, string>();
  const captures: [string, string][] = [];
  for (const [group, value] of Object.entries(match.groups ?? {})) {
    if (value === undefined) continue;
    values.set(group, value);
    const field = cmd.capture?.[group];
    if (field !== undefined) captures.push([field, value]);
  }
  const parsed: ParsedLine = { ok: true, command: chain.address, entry, flags: new Set(), values, captures, normalized: "" };
  parsed.normalized = normalizeLine(def, chain, parsed, line);
  return parsed;
}

/**
 * The normalized form of a line that did not parse, as far as it parsed (exchange-format.md, section 3.9): single
 * spaces between the words as typed; when the command is recognised, its names as in the dictionary, the known flags
 * in declaration order each on its own with its value, then the words that name no flag as typed, then the other
 * words in order. So `journalctl -n все -u x` and `journalctl  --unit=x -n все` read as one wrong line.
 *
 * @param def - The console.
 * @param line - The line as typed.
 * @returns The normalized line.
 */
export function normalizeUnparsed(def: ConsoleDef, line: string): string {
  const words = splitWords(line);
  const chain = commandChain(def, words);
  const cs = def.caseSensitive !== false;
  const name = (s: string) => (cs ? s : s.toLowerCase());
  // An unknown command: only its first word is known to be a command name, so only that word
  // follows the console's case rule — `ENABEL` and `enabel` are one mistake (decision 133).
  if (!chain) return words.map((w, i) => quoteWord(i === 0 ? name(w.text) : w.text)).join(" ");
  const cmd = chain.path[chain.path.length - 1];
  if (cmd.pattern !== undefined) return line.trim().split(/\s+/u).join(" ");
  const flagDefs = chain.path.flatMap((c) => c.flags ?? []);
  const given = new Map<string, string | undefined>();
  const strange: string[] = [];
  const positionals: string[] = [];
  const rest = words.slice(chain.nameWords);
  let flagsEnded = false;
  for (let i = 0; i < rest.length; i += 1) {
    const w = rest[i].text;
    if (flagsEnded || !FLAG_WORD.test(w)) { positionals.push(w); continue; }
    if (w === "--") { flagsEnded = true; continue; }
    if (w.startsWith("--")) {
      const eq = w.indexOf("=");
      const long = eq < 0 ? w.slice(2) : w.slice(2, eq);
      const f = flagDefs.find((x) => x.long !== undefined && same(x.long, long, cs));
      if (!f) { strange.push(w); continue; }
      if (f.value && eq < 0 && i + 1 < rest.length) given.set(f.id, rest[(i += 1)].text);
      else given.set(f.id, f.value && eq >= 0 ? w.slice(eq + 1) : undefined);
      continue;
    }
    for (let j = 1; j < w.length; j += 1) {
      const f = flagDefs.find((x) => x.short !== undefined && same(x.short, w[j], cs));
      if (!f) { strange.push(`-${w.slice(j)}`); break; }
      if (!f.value) { given.set(f.id, undefined); continue; }
      const tail = w.slice(j + 1);
      if (tail) given.set(f.id, tail);
      else given.set(f.id, i + 1 < rest.length ? rest[(i += 1)].text : undefined);
      break;
    }
  }
  const out = chain.path.map((c) => name(c.name));
  for (const f of flagDefs) {
    if (!given.has(f.id)) continue;
    out.push(f.short !== undefined ? `-${name(f.short)}` : `--${name(f.long ?? f.id)}`);
    const v = given.get(f.id);
    if (v !== undefined) out.push(quoteWord(v));
  }
  return [...out, ...strange, ...positionals.map(quoteWord)].join(" ");
}

/**
 * Usage of a command as the player prints it: the summary, the line «Использование: …», a line per flag.
 *
 * @param path - The command and its subcommands.
 * @param lang - The language of the words.
 * @returns The lines.
 */
export function usageLines(path: readonly ConsoleCommand[], lang: ConsoleLanguage = "ru"): string[] {
  const cmd = path[path.length - 1];
  const ids = new Set(path.map((c) => c.id));
  const flagDefs = [...path].reverse().flatMap((c) => c.flags ?? []);
  const valueWord = consoleText(lang, "valueWord", {});
  const flagUse = (f: ConsoleFlag) => {
    const name = f.short !== undefined ? `-${f.short}` : `--${f.long}`;
    const text = f.value ? `${name} <${valueWord}>` : name;
    return needed(f.required, ids) ? text : `[${text}]`;
  };
  const argUse = (a: ConsoleArg) => {
    const t = argTitle(a);
    const text = a.rest ? `${t}...` : t;
    return needed(a.required, ids) ? text : `[${text}]`;
  };
  const parts = [path.map((c) => c.name).join(" "), ...(cmd.pattern !== undefined ? [] : [...flagDefs.map(flagUse), ...(cmd.args ?? []).map(argUse)])];
  const lines: string[] = [];
  if (cmd.summary?.trim()) lines.push(cmd.summary.trim());
  lines.push(`${consoleText(lang, "usage", {})}: ${parts.join(" ")}`);
  if (cmd.pattern !== undefined) return lines;
  const rows = flagDefs.map((f) => {
    const names = [f.short !== undefined ? `-${f.short}` : "", f.long !== undefined ? `--${f.long}` : ""].filter(Boolean).join(", ");
    const left = f.value ? `${names} <${valueWord}>` : names;
    const right = f.choices ? f.choices.join(" | ") : "";
    return [left, right] as const;
  });
  const width = Math.max(0, ...rows.map(([l]) => l.length));
  for (const [left, right] of rows) lines.push(right ? `  ${left.padEnd(width)}   ${right}` : `  ${left}`);
  return lines;
}
