/**
 * @module features/sim-editor/console/console-model
 * @description What the properties of a console show (stage К2, cards 17.1, 17.2), apart from React: the effective
 * look and the look it falls back to, a change of one value of the console's own look, the rows of the dictionary with
 * the search, the help of a command printed by the player's own code (decision 6 of the plan), the modes and the scenes
 * the console stands on.
 */
import type { ConsoleDef, ConsoleLook, Scenario } from "@shared/sim/contract";
import { consoleLook } from "@shared/sim/console-view";
import { usageLines } from "@shared/sim/console/parse";
import { consoleLanguage } from "@shared/sim/console/messages";
import { plural } from "../window/save-status";
import { promptPreview } from "../tree/tree-model";

/** The keys of the colours of a console look, in the order of the section «Вид» (card 17.1). */
export const LOOK_COLORS = ["background", "color", "ok", "warn", "err", "accent", "caret"] as const;

/** A colour key of a console look. */
export type LookColor = (typeof LOOK_COLORS)[number];

/** The labels of the colours, as the wireframe names them. */
export const LOOK_COLOR_LABEL: Record<LookColor, string> = {
  background: "Фон", color: "Текст", ok: "[ok] Успех", warn: "[warn] Предупреждение", err: "[err] Ошибка",
  accent: "[accent] Акцент", caret: "Курсор",
};

/** The monospace fonts the list of «Шрифт» offers after the scenario's own (the wireframe of card 17.1). */
export const CONSOLE_FONTS = ["Consolas", "Courier New", "Lucida Console"];

/**
 * The look a console falls back to: the scenario's look of consoles over the player's defaults.
 *
 * @param s - The scenario.
 * @returns The look without the console's own values.
 */
export function baseConsoleLook(s: Scenario): Required<ConsoleLook> {
  return consoleLook({ id: "", modes: [] }, s.look ?? {});
}

/**
 * The look a console is drawn with: its own values over {@link baseConsoleLook}.
 *
 * @param s - The scenario.
 * @param c - The console.
 * @returns The effective look.
 */
export function effectiveConsoleLook(s: Scenario, c: ConsoleDef): Required<ConsoleLook> {
  return consoleLook(c, s.look ?? {});
}

/**
 * The console's own look with one value changed; `undefined` removes the value, and a look left empty is removed.
 *
 * @param c - The console.
 * @param key - The value.
 * @param value - The new value, or `undefined`.
 * @returns The new own look, or `undefined` when nothing of its own is left.
 */
export function withLookValue<K extends keyof ConsoleLook>(c: ConsoleDef, key: K, value: ConsoleLook[K] | undefined): ConsoleLook | undefined {
  const next: ConsoleLook = { ...c.look, [key]: value };
  for (const k of Object.keys(next) as (keyof ConsoleLook)[]) if (next[k] === undefined) delete next[k];
  return Object.keys(next).length ? next : undefined;
}

/** A row of «Команды» (card 17.2). */
export interface DictRow {
  /** The address of the command: its id. */
  id: string;
  name: string;
  summary: string;
  /** Parsed by a regular expression (decision 129). */
  pattern: boolean;
  /** The number of subcommands. */
  subs: number;
}

/**
 * The rows of the dictionary: the commands of the top level in their order, the ones the search finds.
 *
 * The search looks in the name, the other names, the description and the names of the subcommands, case ignored.
 *
 * @param c - The console.
 * @param query - The text of «Найти команду».
 * @returns The rows.
 */
export function dictRows(c: ConsoleDef, query = ""): DictRow[] {
  const q = query.trim().toLowerCase();
  return (c.commands ?? [])
    .filter((x) => !q || [x.name, ...(x.aliases ?? []), x.summary ?? "", ...(x.sub ?? []).map((y) => y.name)].some((t) => t.toLowerCase().includes(q)))
    .map((x) => ({ id: x.id, name: x.name, summary: x.summary ?? "", pattern: x.pattern !== undefined, subs: x.sub?.length ?? 0 }));
}

/**
 * The tag of a command with subcommands: «подкоманд 2».
 *
 * @param n - The number of subcommands.
 * @returns The text, or `null` without subcommands.
 */
export const subsTag = (n: number): string | null => (n ? `подкоманд ${n}` : null);

/**
 * The help of a dictionary command as the player prints it on an error in the command (card 17.2): its description,
 * «Использование: …» and the rows of the flags, in the language of the scenario.
 *
 * @param s - The scenario.
 * @param c - The console.
 * @param path - The address: `<command>` or `<command>/<subcommand>`.
 * @returns The lines, or none when there is no such command.
 */
export function commandHelp(s: Scenario, c: ConsoleDef, path: string): string[] {
  const [top, sub] = path.split("/");
  const cmd = c.commands?.find((x) => x.id === top);
  if (!cmd) return [];
  const chain = sub === undefined ? [cmd] : [cmd, ...(cmd.sub ?? []).filter((x) => x.id === sub)];
  if (sub !== undefined && chain.length < 2) return [];
  return usageLines(chain, consoleLanguage(s.meta.language));
}

/** A row of «Режимы» (card 17.1). */
export interface ModeRow {
  id: string;
  title: string;
  start: boolean;
  /** «начальный · admin@sed-app:~$»: the prompt with the initial values put in. */
  caption: string;
}

/**
 * The rows of «Режимы»: every mode, its prompt with the initial values of the fields put in, the start one named so.
 *
 * @param s - The scenario.
 * @param c - The console.
 * @returns The rows in the order of the graph.
 */
export function modeRows(s: Scenario, c: ConsoleDef): ModeRow[] {
  return c.modes.map((m) => {
    const prompt = promptPreview(s, m.prompt ?? c.prompt ?? "");
    const caption = [m.start ? "начальный" : "", prompt].filter(Boolean).join(" · ");
    return { id: m.id, title: m.title, start: m.start === true, caption };
  });
}

/**
 * The caption under the modes (card 17.1).
 *
 * @param n - The number of modes.
 * @returns The text.
 */
export function modesCaption(n: number): string {
  const graph = "Что делает каждая команда и куда она переводит — на графе консоли";
  return n === 1 ? `${graph}. У этой консоли режим один: все команды выполняются на месте` : graph;
}

/** A row of «Где стоит» (card 17.1). */
export interface PlaceRow {
  device: string;
  scene: string;
  /** The scene title; with several devices, the device after it. */
  title: string;
  /** «принимает ввод», «только вывод»; «скрыто» after it. */
  caption: string;
}

/**
 * The rows of «Где стоит»: the scenes the console stands on, in document order.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @returns The rows.
 */
export function placeRows(s: Scenario, console: string): PlaceRow[] {
  const many = s.variants.length > 1;
  return s.variants.flatMap((v) => v.scenes.flatMap((sc) => {
    const p = sc.consoles?.find((x) => x.console === console);
    if (!p) return [];
    const title = `${sc.title ?? sc.id}${many ? ` · ${v.title}` : ""}`;
    const caption = [p.editable === false ? "только вывод" : "принимает ввод", p.hidden ? "скрыто" : ""].filter(Boolean).join(" · ");
    return [{ device: v.id, scene: sc.id, title, caption }];
  }));
}

/**
 * The subtitles of the sections of a console (card 17.1): «6 · свой словарь консоли», «1 · граф сессии», «1 сцена».
 *
 * @param s - The scenario.
 * @param c - The console.
 * @returns The subtitles by section.
 */
export function sectionSubtitles(s: Scenario, c: ConsoleDef): { commands: string; modes: string; places: string } {
  const places = placeRows(s, c.id).length;
  return {
    commands: `${c.commands?.length ?? 0} · свой словарь консоли`,
    modes: `${c.modes.length} · граф сессии`,
    places: places ? plural(places, ["сцена", "сцены", "сцен"]) : "нигде",
  };
}

/**
 * The index a dragged row of the dictionary takes when dropped before the row `to` (the gap after the last row is
 * `rows.length`).
 *
 * @param from - The index of the dragged row in the whole list.
 * @param to - The index of the row it is dropped before, in the whole list.
 * @returns The new index for `moveCommand`.
 */
export const dropTarget = (from: number, to: number): number => (from < to ? to - 1 : to);

