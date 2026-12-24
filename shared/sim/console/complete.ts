/**
 * @module shared/sim/console/complete
 *
 * Tab completion in a console (`docs/specs/sim-scenario/exchange-format.md`, section 3.9, decision 130). By the
 * console's `completion`: `commands` — names of commands and subcommands, `all` — also flags and the values of a
 * flag's `choices`. Only commands available in the current mode and in every mode are offered. One match is put in
 * with a space after it; several — their common beginning; the caller prints the list on the second Tab.
 *
 * Pure and framework-free.
 */
import type { ConsoleCommand, ConsoleDef } from "../contract";
import { commandChain, splitWords } from "./parse";

/** What a Tab press gives. */
export interface Completion {
  /** The input after the press: unchanged when there is nothing to put in. */
  text: string;
  /** Every match of the word being completed, in dictionary order. */
  matches: string[];
}

/**
 * Complete the last word of the input.
 *
 * @param def - The console.
 * @param input - The input line as it stands.
 * @param available - Is a dictionary command (its address) available in the current mode or in every mode?
 * @returns The new input and the matches.
 */
export function complete(def: ConsoleDef, input: string, available: (address: string) => boolean): Completion {
  const mode = def.completion ?? "off";
  if (mode === "off") return { text: input, matches: [] };
  const cs = def.caseSensitive !== false;
  const starts = (s: string, p: string) => (cs ? s.startsWith(p) : s.toLowerCase().startsWith(p.toLowerCase()));
  const fresh = input === "" || /\s$/u.test(input);
  const words = splitWords(input);
  const partial = fresh ? "" : words[words.length - 1]?.text ?? "";
  const before = fresh ? words : words.slice(0, -1);

  // A command is offered when it, or a subcommand under it, is available.
  const offered = (c: ConsoleCommand, address: string): boolean =>
    available(address) || (c.sub ?? []).some((s) => offered(s, `${address}/${s.id}`));

  let candidates: string[] = [];
  if (before.length === 0) {
    candidates = (def.commands ?? []).filter((c) => offered(c, c.id)).map((c) => c.name);
  } else {
    const chain = commandChain(def, before);
    if (chain) {
      const last = chain.path[chain.path.length - 1];
      const opensAt = chain.path.some((_, i) => available(chain.path.slice(0, i + 1).map((c) => c.id).join("/")));
      const flags = chain.path.flatMap((c) => c.flags ?? []);
      if (chain.nameWords === before.length && !partial.startsWith("-")) {
        candidates = (last.sub ?? []).filter((s) => offered(s, `${chain.address}/${s.id}`)).map((s) => s.name);
      }
      if (mode === "all" && opensAt) {
        if (partial.startsWith("-")) {
          candidates = flags.flatMap((f) => [f.long !== undefined ? `--${f.long}` : null, f.short !== undefined ? `-${f.short}` : null])
            .filter((x): x is string => x !== null);
        } else {
          const prev = before[before.length - 1]?.text ?? "";
          const flag = flags.find((f) => f.value && (prev === `--${f.long}` || prev === `-${f.short}`));
          if (flag?.choices) candidates = flag.choices.slice();
        }
      }
    }
  }
  const matches = candidates.filter((c) => starts(c, partial));
  const head = input.slice(0, input.length - partial.length);
  if (matches.length === 1) return { text: `${head}${matches[0]} `, matches };
  if (matches.length > 1) {
    let common = matches[0];
    for (const m of matches.slice(1)) {
      let i = 0;
      while (i < common.length && i < m.length && (cs ? common[i] === m[i] : common[i].toLowerCase() === m[i].toLowerCase())) i += 1;
      common = common.slice(0, i);
    }
    return { text: common.length > partial.length ? `${head}${common}` : input, matches };
  }
  return { text: input, matches };
}
