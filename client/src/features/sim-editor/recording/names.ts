/**
 * @module features/sim-editor/recording/names
 * @description Names of the scenes and elements a recording makes, plan of the recording import, stage И1, task Р8
 * (decision 16, card 19.8).
 *
 * - **Template names.** A scene without the author's name is «Сцена 001», «Сцена 002» in the order of the new scenes of
 *   the recording; an element (a fragment, a scrolled list) is «Элемент 001» in the order of the recording. On an
 *   import into a scenario the numbering goes on from it: the first number after the largest «Сцена NNN» or
 *   «Элемент NNN» there.
 * - **Numbers do not move.** A number is given at the analysis and is kept through moves of rows and changes of roles:
 *   a scene that became a fragment frees its number, the others are not renumbered, and a frame that starts a scene
 *   or an element later gets the next number after the largest ever given ({@link NameBook}).
 * - **Hint from the window title.** `frames[].title` of the frame that starts a scene is offered as its name: the part
 *   every title shares («СЭД · » before, « — Mozilla Firefox» after) is dropped, a repeated hint gets «2», «3». Only a
 *   hint: the name stays the template until the author takes it.
 * - **Never empty.** A name cleared by the author goes back to the template.
 */

/** The two kinds of named things. */
export type NameKind = "scene" | "element";

/** The word of a template name. */
const WORD: Record<NameKind, string> = { scene: "Сцена", element: "Элемент" };

/** Separators a common part of window titles ends at. */
const SEPARATORS = [" · ", " — ", " – ", " - ", " | ", ": "];

/**
 * The template name with a number: three digits, more when the number needs them.
 *
 * @param kind - Scene or element.
 * @param n - The number, from 1.
 * @returns «Сцена 001», «Элемент 012», «Сцена 1000».
 */
export function templateName(kind: NameKind, n: number): string {
  return `${WORD[kind]} ${String(n).padStart(3, "0")}`;
}

/**
 * The number of a template name, or null for any other name.
 *
 * @param kind - Scene or element.
 * @param name - A name.
 * @returns The number.
 */
export function templateNumber(kind: NameKind, name: string): number | null {
  const m = new RegExp(`^${WORD[kind]} (\\d{3,})$`).exec(name.trim());
  return m ? Number(m[1]) : null;
}

/**
 * The numbers given so far, per kind; the next number is always after the largest one given or found in the
 * scenario, so a freed number is not given again and nothing is renumbered (decision 16).
 */
export class NameBook {
  private readonly last: Record<NameKind, number>;
  private readonly given = new Map<string, number>();

  /**
   * @param existing - The names of the scenes and of the elements of the scenario the recording goes into.
   */
  constructor(existing: { scenes?: readonly string[]; elements?: readonly string[] } = {}) {
    const top = (kind: NameKind, names: readonly string[] = []) =>
      names.reduce((m, n) => Math.max(m, templateNumber(kind, n) ?? 0), 0);
    this.last = { scene: top("scene", existing.scenes), element: top("element", existing.elements) };
  }

  /**
   * The number of a thing: the one it has, or the next one.
   *
   * @param kind - Scene or element.
   * @param key - What is named, stable through the session of the import window (for example `scene:12` by the frame
   *   that starts it).
   * @returns The number.
   */
  number(kind: NameKind, key: string): number {
    const k = `${kind}:${key}`;
    const had = this.given.get(k);
    if (had !== undefined) return had;
    const n = ++this.last[kind];
    this.given.set(k, n);
    return n;
  }

  /**
   * The template name of a thing.
   *
   * @param kind - Scene or element.
   * @param key - What is named.
   * @returns The name with its number.
   */
  name(kind: NameKind, key: string): string {
    return templateName(kind, this.number(kind, key));
  }

  /**
   * Free the number of a thing that is no longer of this kind; the number is not given again.
   *
   * @param kind - Scene or element.
   * @param key - What was named.
   */
  release(kind: NameKind, key: string): void {
    this.given.delete(`${kind}:${key}`);
  }
}

/**
 * The name to use: the author's when there is one, else the template.
 *
 * @param own - What the author typed, or null.
 * @param template - The template name.
 * @returns The name; never empty.
 */
export function nameOrTemplate(own: string | null | undefined, template: string): string {
  const t = (own ?? "").trim();
  return t ? t : template;
}

/**
 * Hints for the names of scenes from the titles of the windows that start them.
 *
 * @param titles - The title of the first frame of each scene, in the order of the scenes; null where there is none
 *   (Wayland, the target «Область» or «Весь экран»).
 * @returns The hint of each scene, or null without a title or when nothing is left of it.
 */
export function titleHints(titles: readonly (string | null | undefined)[]): (string | null)[] {
  const present = titles.map((t) => (t ?? "").trim()).filter((t) => t);
  const distinct = [...new Set(present)];
  const [head, tail] = distinct.length > 1 ? commonParts(distinct) : [0, 0];
  const seen = new Map<string, number>();
  return titles.map((raw) => {
    const t = (raw ?? "").trim();
    if (!t) return null;
    const core = t.slice(head, t.length - tail).trim();
    if (!core) return null;
    const n = (seen.get(core) ?? 0) + 1;
    seen.set(core, n);
    return n === 1 ? core : `${core} ${n}`;
  });
}

/**
 * The length of the part every title starts with and of the part every title ends with, each cut back to a separator
 * so that no word is split.
 *
 * @param titles - Two or more different titles.
 * @returns The lengths of the common head and tail.
 */
function commonParts(titles: readonly string[]): [number, number] {
  let head = titles.reduce((p, t) => commonPrefix(p, t), titles[0]);
  head = cutAfterSeparator(head);
  const reversed = titles.map((t) => [...t].reverse().join(""));
  let tail = [...reversed.reduce((p, t) => commonPrefix(p, t), reversed[0])].reverse().join("");
  tail = cutBeforeSeparator(tail);
  return [head.length, tail.length];
}

/** The common beginning of two strings. */
function commonPrefix(a: string, b: string): string {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return a.slice(0, i);
}

/** A common head up to and including its last separator, or nothing. */
function cutAfterSeparator(head: string): string {
  let end = 0;
  for (const s of SEPARATORS) {
    const at = head.lastIndexOf(s);
    if (at >= 0) end = Math.max(end, at + s.length);
  }
  return head.slice(0, end);
}

/** A common tail from its first separator on, or nothing. */
function cutBeforeSeparator(tail: string): string {
  let start = tail.length;
  for (const s of SEPARATORS) {
    const at = tail.indexOf(s);
    if (at >= 0) start = Math.min(start, at);
  }
  return tail.slice(start);
}
