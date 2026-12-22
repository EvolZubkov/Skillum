/**
 * @module shared/sim/console/normalize
 *
 * The normalized form of a parsed line (`docs/specs/sim-scenario/exchange-format.md`, section 3.9): one spelling
 * for every way of typing the same command, so that `ls -la /tmp`, `ls -a -l /tmp` and `ls --all -l /tmp` read as
 * one line wherever lines are compared — in the condition `{ line }` and in analytics «Типичные ошибки».
 *
 * The form: the main name and the subcommands, the flags given in their declaration order, each on its own with its
 * value (`-l -a`, `-n 5`), then the arguments in order; single spaces; a word with a space, a quote or nothing in it
 * goes in double quotes; names in lower case when the console is not case-sensitive. A short spelling of a flag wins
 * over the long one. The form is computed, never stored.
 *
 * Pure and framework-free.
 */
import type { ConsoleCommand, ConsoleDef } from "../contract";
import type { CommandChain, ParsedLine } from "./parse";

/**
 * Quote a word for the normalized form when it needs it.
 *
 * @param word - The word.
 * @returns The word as is, or in double quotes with `"` and `\` escaped.
 */
export function quoteWord(word: string): string {
  return word === "" || /[\s"'\\]/u.test(word) ? `"${word.replace(/["\\]/g, (c) => `\\${c}`)}"` : word;
}

/**
 * The normalized form of a line that parsed.
 *
 * @param def - The console.
 * @param chain - The command and its subcommands, as {@link commandChain} found them.
 * @param parsed - The parsed line.
 * @param line - The line as typed: a `pattern` command's form is the line itself with single spaces.
 * @returns The normalized line.
 */
export function normalizeLine(def: ConsoleDef, chain: CommandChain, parsed: ParsedLine, line: string): string {
  const cs = def.caseSensitive !== false;
  const name = (s: string) => (cs ? s : s.toLowerCase());
  const cmd: ConsoleCommand = chain.path[chain.path.length - 1];
  if (cmd.pattern !== undefined) return line.trim().split(/\s+/u).join(" ");
  const words: string[] = chain.path.map((c) => name(c.name));
  for (const f of chain.path.flatMap((c) => c.flags ?? [])) {
    if (!parsed.flags.has(f.id)) continue;
    words.push(f.short !== undefined ? `-${name(f.short)}` : `--${name(f.long ?? f.id)}`);
    const v = parsed.values.get(f.id);
    if (f.value && v !== undefined) words.push(quoteWord(v));
  }
  for (const a of cmd.args ?? []) {
    const v = parsed.values.get(a.id);
    if (v === undefined) continue;
    words.push(a.rest ? v.split(/\s+/u).filter(Boolean).map(quoteWord).join(" ") : quoteWord(v));
  }
  return words.join(" ");
}
