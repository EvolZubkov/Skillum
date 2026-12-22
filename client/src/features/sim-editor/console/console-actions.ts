/**
 * @module features/sim-editor/console/console-actions
 * @description What the window does with consoles (stage К2, PLAN_sim_console_k2.md, task 2; cards 17.1, 17.2, 17.6,
 * 17.15): the «…» menus of the tree rows of a console, a mode, a dictionary command and a console place, «Вставка ›
 * Консоль ▸», and one function that turns a menu command, a «+» of the tree or Delete into an action over the document.
 * The window only carries the action out — applies it with undo, asks first, selects or starts renaming — so the
 * console logic stays out of `editor-window` (decision 1 of the plan).
 *
 * Deleting asks first when it takes more than the row (card 17.7): a console always — its places and every reaction
 * naming it go with it; a mode holding commands or entered by arrows; a dictionary command acting in some mode.
 */
import type { Box, Scenario } from "@shared/sim/contract";
import type { Selection } from "../document/selection";
import {
  addCommand, addConsole, addMode, commandAt, commandText, commandUses, consoleOf, consolePlaces, modeOf, moveCommand,
  placeConsole, removeCommand, removeConsole, removeConsolePlace, removeMode, removeScope, removeTransition, setConsole,
  setCommand, setConsolePlace, setMode, setStartMode, addScope, commandPaths, commandScopes, makeEverywhere, scopeCommands,
} from "../document/consoles";
import { promptPreview } from "../tree/tree-model";
import { DIV, item, type MenuCommand, type MenuDividerEntry, type MenuEntry } from "../window/menus";
import { SCOPE_HELD } from "./dict-model";
import { EVERYWHERE } from "./graph-model";

/** Why an item of a later task of stage К2 stands disabled. */
export const CONSOLE_LATER = "Появится на следующих этапах редактора";

/** Why the last mode of a console cannot go (exchange-format.md, section 3.9: at least one mode). */
export const LAST_MODE = "Единственный режим консоли удалить нельзя";

/** Why a console cannot be placed: no scene is shown. */
export const NO_SCENE = "Откройте сцену, на которую поставить консоль";

/** Why a console cannot be placed twice (card 17.15). */
export const PLACED = "Уже стоит на этой сцене";

/** Why a command parsed by a regular expression has no subcommands (card 17.5). */
export const PATTERN_NO_SUB = "У команды, разобранной по выражению, подкоманд нет";

/** What the window does. */
export type ConsoleAction =
  /** Applies a change with undo and selects the object. */
  | { kind: "apply"; label: string; run: (d: Scenario) => Scenario | null; select?: Selection }
  /** Asks first, then applies (card 17.7). */
  | { kind: "ask"; title: string; text: string; confirm: string; label: string; run: (d: Scenario) => Scenario | null; select?: Selection }
  /** Selects an object. */
  | { kind: "select"; where: Selection };

/** The menus of the row kinds of consoles. */
export type ConsoleRow = Extract<Selection, { kind: "console" | "consoleCommand" | "consolePlace" }>;

/**
 * Whether a selection is one of the console rows.
 *
 * @param w - The selection.
 * @returns `true` for a console, a mode, a dictionary command and a console place.
 */
export const isConsoleRow = (w: Selection | null): w is ConsoleRow =>
  w?.kind === "console" || w?.kind === "consoleCommand" || w?.kind === "consolePlace";

/** The console a selection is about: a console row, or «Режимы» and «Команды» of a console. */
const consoleIdOf = (w: Selection | null): string | undefined =>
  (isConsoleRow(w) || w?.kind === "consoleScope" ? w.console : w?.kind === "section" ? w.console : undefined);

/** Why a command cannot be added to a mode a second time: it already acts there (card 17.6). */
export const IN_MODE = "Уже действует в этом режиме";

/**
 * The dictionary commands to pick for a mode (card 17.6, «Добавить команду на месте», «Добавить переход», a new
 * arrow): every address in dictionary order, the commands the mode already holds disabled.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param mode - The mode.
 * @param command - The menu command of an item: its argument is the address.
 * @param heldOff - The commands the mode holds stand disabled: a command on the spot is added once, an arrow adds a
 * branch to a held command.
 * @returns The entries.
 */
export function modeCommandItems(s: Scenario, console: string, mode: string, command: MenuCommand, heldOff = true): MenuEntry[] {
  const c = consoleOf(s, console);
  if (!c) return [];
  const held = new Set((scopeCommands(c, mode) ?? []).map((mc) => mc.command));
  return commandPaths(c).map((path) => item(command, commandText(c, path), commandAt(c, path)?.pattern !== undefined ? "regex" : "terminal", {
    arg: path, disabled: heldOff && held.has(path) ? IN_MODE : false,
  }));
}

/**
 * The modes an arrow can lead into from a mode (card 17.6, «Добавить переход»): every other mode.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param from - The mode the arrow starts in.
 * @returns The entries.
 */
export function targetModeItems(s: Scenario, console: string, from: string): MenuEntry[] {
  const c = consoleOf(s, console);
  return (c?.modes ?? []).filter((m) => m.id !== from).map((m) => item("consoleOutTo", m.title, m.start ? "circle-play" : "circle-dot", { arg: m.id }));
}

/**
 * The modes to add a scope of a command in (card 17.8, «Добавить область действия»): every mode with its prompt, the
 * modes where the command already acts disabled with «уже есть», then «Во всех режимах».
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param command - The dictionary address.
 * @returns The entries.
 */
export function scopeModeItems(s: Scenario, console: string, command: string): (MenuEntry | MenuDividerEntry)[] {
  const c = consoleOf(s, console);
  if (!c) return [];
  const held = commandScopes(c, command);
  const modes = c.modes.map((m) => {
    const there = held.includes(m.id);
    return item("consoleAddScope", m.title || m.id, m.start ? "circle-play" : "circle-dot", {
      arg: m.id, disabled: there ? IN_MODE : false, meta: there ? SCOPE_HELD : promptPreview(s, m.prompt ?? c.prompt ?? "") || undefined,
    });
  });
  const every = held.some((x) => typeof x !== "string");
  return [
    ...modes,
    DIV,
    item("consoleAddScope", "Во всех режимах", "layers-2", { arg: EVERYWHERE, disabled: every ? IN_MODE : false, ...(every ? { meta: SCOPE_HELD } : {}) }),
  ];
}

/**
 * The «…» menu of a console row.
 *
 * @param s - The scenario.
 * @param w - The row.
 * @returns The label and the entries, or `null` when the object is gone.
 */
export function consoleRowMenu(s: Scenario, w: ConsoleRow): { label: string; entries: (MenuEntry | MenuDividerEntry)[] } | null {
  const c = consoleOf(s, w.console);
  if (!c) return null;
  const title = c.title ?? c.id;
  if (w.kind === "consolePlace") {
    return {
      label: `Действия с местом консоли «${title}»`,
      entries: [
        item("openConsoleDef", "Открыть описание", "arrow-right"),
        item("openConsoleGraph", "Открыть граф", "workflow"),
        DIV,
        item("delete", "Убрать со сцены", "trash-2", { danger: true }),
      ],
    };
  }
  if (w.kind === "consoleCommand") {
    const cmd = commandAt(c, w.command);
    if (!cmd) return null;
    const top = !w.command.includes("/");
    return {
      label: `Действия с командой «${commandText(c, w.command)}»`,
      entries: [
        ...(top ? [item("addSubcommand", "Добавить подкоманду", "plus", { disabled: cmd.pattern !== undefined ? PATTERN_NO_SUB : false })] : []),
        item("rename", "Переименовать", "pencil"),
        DIV,
        item("moveUp", "Переместить вверх", "arrow-up", { disabled: moveCommand(s, c.id, w.command, indexOf(c, w.command) - 1) === null }),
        item("moveDown", "Переместить вниз", "arrow-down", { disabled: moveCommand(s, c.id, w.command, indexOf(c, w.command) + 1) === null }),
        DIV,
        item("delete", "Удалить", "trash-2", { danger: true }),
      ],
    };
  }
  if (w.mode !== undefined) {
    const m = modeOf(c, w.mode);
    if (!m) return null;
    return {
      label: `Действия с режимом «${m.title}»`,
      entries: [
        item("makeStartMode", "Сделать начальным", "circle-play", { disabled: m.start === true }),
        item("rename", "Переименовать", "pencil"),
        DIV,
        item("delete", "Удалить", "trash-2", { danger: true, disabled: c.modes.length < 2 ? LAST_MODE : false }),
      ],
    };
  }
  return {
    label: `Действия с консолью «${title}»`,
    entries: [
      item("addConsoleMode", "Добавить режим", "plus"),
      item("addConsoleCommand", "Добавить команду", "plus"),
      DIV,
      item("openConsoleGraph", "Открыть граф", "workflow"),
      item("rename", "Переименовать", "pencil"),
      DIV,
      item("delete", "Удалить", "trash-2", { danger: true }),
    ],
  };
}

/** The index of a dictionary command in its list. */
function indexOf(c: NonNullable<ReturnType<typeof consoleOf>>, path: string): number {
  const [top, sub] = path.split("/");
  const list = sub === undefined ? (c.commands ?? []) : (c.commands?.find((x) => x.id === top)?.sub ?? []);
  return list.findIndex((x) => x.id === (sub ?? top));
}

/**
 * «Вставка › Консоль ▸» (cards 17.1, 17.15): the consoles of the scenario to put on the shown scene — one already
 * there stands disabled — and «Новая консоль».
 *
 * @param s - The scenario.
 * @param device - The device of the shown scene.
 * @param scene - The shown scene, if any.
 * @returns The entries.
 */
export function insertConsoleItems(s: Scenario, device: string | undefined, scene: string | undefined): (MenuEntry | MenuDividerEntry)[] {
  const sc = device && scene ? s.variants.find((v) => v.id === device)?.scenes.find((x) => x.id === scene) : undefined;
  const list = (s.consoles ?? []).map((c) => item("placeConsole", c.title ?? c.id, "square-terminal", {
    arg: c.id,
    disabled: !sc ? NO_SCENE : sc.consoles?.some((p) => p.console === c.id) ? PLACED : false,
  }));
  return [...list, ...(list.length ? [DIV] : []), item("newConsole", "Новая консоль", "plus")];
}

/**
 * The window of a new console place: in the middle of the screen, at most 800 × 400 (card 17.15).
 *
 * @param screen - The screen of the device.
 * @returns The box.
 */
export function defaultConsoleBox(screen: { w: number; h: number }): Box {
  const w = Math.round(Math.min(800, screen.w * 0.6));
  const h = Math.round(Math.min(400, screen.h * 0.4));
  return { x: Math.round((screen.w - w) / 2), y: Math.round((screen.h - h) / 2), w, h };
}

/** Where a command of the window acts. */
export interface ConsoleContext {
  /** The device and scene shown on the canvas, if any: «Вставка › Консоль ▸» puts the console there. */
  device?: string;
  scene?: string;
}

/**
 * The action of a command over consoles.
 *
 * @param s - The scenario.
 * @param cmd - The command.
 * @param arg - Its argument.
 * @param cur - The selection.
 * @param ctx - Where it acts.
 * @returns The action, or `null` when the command is not about consoles or does not apply.
 */
export function consoleAction(s: Scenario, cmd: MenuCommand, arg: string | undefined, cur: Selection | null, ctx: ConsoleContext = {}): ConsoleAction | null {
  switch (cmd) {
    case "newConsole": {
      const r = addConsole(s);
      return { kind: "apply", label: "Добавить консоль", run: () => r.scenario, select: { kind: "console", console: r.id } };
    }
    case "placeConsole": {
      const v = s.variants.find((x) => x.id === ctx.device);
      if (!arg || !v || !ctx.scene) return null;
      const box = defaultConsoleBox(v.screen);
      const { device, scene } = { device: v.id, scene: ctx.scene };
      return {
        kind: "apply", label: "Поставить консоль на сцену", run: (d) => placeConsole(d, device, scene, arg, box),
        select: { kind: "consolePlace", device, scene, console: arg },
      };
    }
    case "addConsoleMode": {
      const id = consoleIdOf(cur);
      const r = id === undefined ? null : addMode(s, id);
      return r && { kind: "apply", label: "Добавить режим", run: () => r.scenario, select: { kind: "console", console: id!, mode: r.id } };
    }
    case "addConsoleCommand":
    case "addSubcommand": {
      const id = consoleIdOf(cur);
      if (id === undefined) return null;
      const parent = cmd === "addSubcommand" && cur?.kind === "consoleCommand" ? cur.command.split("/")[0] : undefined;
      const r = addCommand(s, id, parent);
      return r && {
        kind: "apply", label: parent ? "Добавить подкоманду" : "Добавить команду", run: () => r.scenario,
        select: { kind: "consoleCommand", console: id, command: r.path },
      };
    }
    case "makeStartMode":
      if (cur?.kind !== "console" || cur.mode === undefined) return null;
      { const { console, mode } = cur; return { kind: "apply", label: "Сделать режим начальным", run: (d) => setStartMode(d, console, mode) }; }
    case "openConsoleDef":
      return cur?.kind === "consolePlace" ? { kind: "select", where: { kind: "console", console: cur.console } } : null;
    case "moveUp":
    case "moveDown": {
      if (cur?.kind !== "consoleCommand") return null;
      const c = consoleOf(s, cur.console);
      if (!c) return null;
      const to = indexOf(c, cur.command) + (cmd === "moveUp" ? -1 : 1);
      const { console, command } = cur;
      return { kind: "apply", label: cmd === "moveUp" ? "Переместить команду вверх" : "Переместить команду вниз", run: (d) => moveCommand(d, console, command, to) };
    }
    case "consoleAddHere": {
      if (cur?.kind !== "console" || cur.mode === undefined || !arg) return null;
      const { console, mode } = cur;
      return {
        kind: "apply", label: "Добавить команду на месте", run: (d) => addScope(d, console, mode, arg),
        select: { kind: "consoleScope", console, mode, command: arg },
      };
    }
    case "consoleAddScope": {
      if (cur?.kind !== "consoleCommand" || !arg) return null;
      const c = consoleOf(s, cur.console);
      if (!c) return null;
      const { console, command } = cur;
      if (arg !== EVERYWHERE) {
        return { kind: "apply", label: "Добавить область действия", run: (d) => addScope(d, console, arg, command), select: cur };
      }
      // «Во всех режимах» takes the scopes of single modes away (card 17.8): it asks first when they react.
      const base: ConsoleAction = { kind: "apply", label: "Сделать команду доступной во всех режимах", run: (d) => makeEverywhere(d, console, command), select: cur };
      const holding = c.modes.filter((m) => m.commands?.some((mc) => mc.command === command));
      const reacts = holding.some((m) => m.commands!.some((mc) => mc.command === command && (mc.otherwise?.length || mc.branches?.some((b) => b.when !== undefined || b.effects.length))));
      if (!reacts) return base;
      const name = (m: { title: string; id: string }) => `«${m.title || m.id}»`;
      const [first, ...rest] = holding;
      return {
        ...base, kind: "ask", title: `Команда «${commandText(c, command)}» во всех режимах?`, confirm: "Во всех режимах",
        text: rest.length
          ? `Области действия в режимах ${holding.map(name).join(", ")} уйдут: условия и реакции из ${name(first)} перейдут во «Все режимы», из остальных — пропадут.`
          : `Область действия в режиме ${name(first)} уйдёт: её условия и реакции перейдут во «Все режимы».`,
      };
    }
    case "delete":
      if (cur?.kind === "consoleScope") {
        const { console, mode, command, to } = cur;
        const at = mode ?? { everywhere: true as const };
        return to !== undefined
          ? { kind: "apply", label: "Удалить переход", run: (d) => removeTransition(d, console, at, command, to), select: mode !== undefined ? { kind: "console", console, mode } : { kind: "console", console } }
          : { kind: "apply", label: "Убрать команду из режима", run: (d) => removeScope(d, console, at, command), select: mode !== undefined ? { kind: "console", console, mode } : { kind: "console", console } };
      }
      return isConsoleRow(cur) ? deleteAction(s, cur) : null;
    default:
      return null;
  }
}

/** The action of Delete on a console row (cards 17.6, 17.7, 17.15). */
function deleteAction(s: Scenario, w: ConsoleRow): ConsoleAction | null {
  const c = consoleOf(s, w.console);
  if (!c) return null;
  const title = c.title ?? c.id;
  if (w.kind === "consolePlace") {
    const { device, scene, console } = w;
    return { kind: "apply", label: "Убрать консоль со сцены", run: (d) => removeConsolePlace(d, device, scene, console), select: { kind: "scene", device, scene } };
  }
  if (w.kind === "consoleCommand") {
    const uses = commandUses(c, w.command);
    const { console, command } = w;
    const base: ConsoleAction = { kind: "apply", label: "Удалить команду", run: (d) => removeCommand(d, console, command), select: { kind: "console", console } };
    if (!uses) return base;
    return {
      ...base, kind: "ask", title: `Удалить команду «${commandText(c, command)}»?`, confirm: "Удалить",
      text: `Команда действует в режимах консоли: ${uses === 1 ? "её переход или команда на месте уберётся" : `уберутся её переходы и команды на месте — ${uses}`}. Связанные вехи маршрутов останутся, их покажут проверки.`,
    };
  }
  if (w.mode !== undefined) {
    const m = modeOf(c, w.mode);
    if (!m || c.modes.length < 2) return null;
    const { console, mode } = w;
    const entered = [...c.modes.flatMap((x) => x.commands ?? []), ...(c.everywhere ?? [])]
      .some((mc) => JSON.stringify(mc).includes(`"mode":"${mode}"`));
    const base: ConsoleAction = { kind: "apply", label: "Удалить режим", run: (d) => removeMode(d, console, mode), select: { kind: "console", console } };
    if (!m.commands?.length && !entered) return base;
    return {
      ...base, kind: "ask", title: `Удалить режим «${m.title}»?`, confirm: "Удалить",
      text: "Уйдут его команды и переходы, которые в него ведут; условия «режим консоли» на него очистятся. Вехи маршрутов останутся, их покажут проверки.",
    };
  }
  const places = consolePlaces(s, c.id).length;
  const { console } = w;
  return {
    kind: "ask", label: "Удалить консоль", run: (d) => removeConsole(d, console), select: { kind: "section", section: "consoles" },
    title: `Удалить консоль «${title}»?`, confirm: "Удалить",
    text: `${places ? `Консоль уберётся со сцен: ${places}. ` : ""}Уйдут её режимы и словарь, реакции и условия, которые её называют. Вехи маршрутов останутся, их покажут проверки.`,
  };
}

/**
 * A new title or name typed in the tree (cards 17.1, 17.3, 17.6): of a console, a mode or a dictionary command.
 *
 * @param s - The scenario.
 * @param w - The row.
 * @param title - The text.
 * @returns The action, or `null` when it does not apply.
 */
export function renameAction(s: Scenario, w: Selection, title: string): ConsoleAction | null {
  const t = title.trim();
  if (!t) return null;
  if (w.kind === "console" && w.mode === undefined) {
    const { console } = w;
    return { kind: "apply", label: "Переименовать консоль", run: (d) => setConsole(d, console, { title: t }) };
  }
  if (w.kind === "console" && w.mode !== undefined) {
    const { console, mode } = w;
    return { kind: "apply", label: "Переименовать режим", run: (d) => setMode(d, console, mode, { title: t }) };
  }
  if (w.kind === "consoleCommand") {
    const { console, command } = w;
    // A command is typed by its name: a space would make two words of it.
    if (/\s/.test(t)) return null;
    return { kind: "apply", label: "Переименовать команду", run: (d) => setCommand(d, console, command, { name: t }) };
  }
  return null;
}

/**
 * The eye of a console place in the tree: «Скрыто» on and off (card 17.15).
 *
 * @param w - The row.
 * @param hidden - Whether it is hidden now.
 * @returns The action, or `null` for another row.
 */
export function hiddenAction(w: Selection, hidden: boolean): ConsoleAction | null {
  if (w.kind !== "consolePlace") return null;
  const { device, scene, console } = w;
  return { kind: "apply", label: hidden ? "Показать" : "Скрыть", run: (d) => setConsolePlace(d, device, scene, console, { hidden: hidden ? undefined : true }) };
}
