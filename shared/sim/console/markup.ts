/**
 * @module shared/sim/console/markup
 *
 * The text of console output (`docs/specs/sim-scenario/exchange-format.md`, section 6.1, decision 132):
 *
 * - templates — `{{<field>}}` is the current value of a field or a system attribute, `{{arg.<id>}}` the value of an
 *   argument or a flag of the parsed line; an unknown name gives an empty string. Prompts, `print` and text values of
 *   `set` go through the same substitution;
 * - markup — `[ok]`, `[warn]`, `[err]`, `[accent]`, `[b]` open a style, `[/]` closes the last one, `\[` is the
 *   bracket itself; anything else in brackets is plain text. ANSI sequences are not supported: an escape sequence is
 *   dropped.
 *
 * Pure and framework-free.
 */

/** The styles of console markup. */
export type ConsoleStyle = "ok" | "warn" | "err" | "accent" | "b";

/** A run of text in the same styles. */
export interface Segment {
  text: string;
  /** Open styles, outermost first. */
  styles: ConsoleStyle[];
}

const STYLES = new Set<string>(["ok", "warn", "err", "accent", "b"]);

/**
 * Fill a template.
 *
 * @param template - The text with `{{<field>}}` and `{{arg.<id>}}`.
 * @param field - The value of a field or attribute as text.
 * @param arg - The value of an argument or flag of the current line; absent — none.
 * @returns The text.
 */
export function fillTemplate(template: string, field: (id: string) => string, arg?: (id: string) => string | undefined): string {
  return template.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, name: string) => {
    if (name.startsWith("arg.")) return arg?.(name.slice(4)) ?? "";
    return field(name);
  });
}

/**
 * Split a line of output into styled segments.
 *
 * @param line - One line of `print` output, after substitution.
 * @returns The segments in order; adjacent text of the same styles is one segment.
 */
export function parseMarkup(line: string): Segment[] {
  const out: Segment[] = [];
  const open: ConsoleStyle[] = [];
  let text = "";
  const flush = () => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.styles.join() === open.join()) last.text += text;
    else out.push({ text, styles: open.slice() });
    text = "";
  };
  const src = line.replace(/\u001b(?:\[[0-9;?]*[ -\/]*[@-~])?/g, "");
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === "\\" && src[i + 1] === "[") {
      text += "[";
      i += 1;
      continue;
    }
    if (ch === "[") {
      const end = src.indexOf("]", i);
      const tag = end < 0 ? "" : src.slice(i + 1, end);
      if (tag === "/" || STYLES.has(tag)) {
        flush();
        if (tag === "/") open.pop();
        else open.push(tag as ConsoleStyle);
        i = end;
        continue;
      }
    }
    text += ch;
  }
  flush();
  return out;
}

/**
 * The plain text of a line of output: markup removed.
 *
 * @param line - The line.
 * @returns The text the participant reads.
 */
export function plainText(line: string): string {
  return parseMarkup(line).map((s) => s.text).join("");
}
