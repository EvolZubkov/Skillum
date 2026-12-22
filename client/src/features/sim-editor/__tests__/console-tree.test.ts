/**
 * @module features/sim-editor/__tests__/console-tree
 * @description Stage К2, task 2 (PLAN_sim_console_k2.md): the consoles in the «Структура» tree — «Атрибуты системы»
 * and «Консоли» after «Поля», the modes and the dictionary of a console, the console places of a scene — and what the
 * window does with them: the row menus, «Вставка › Консоль ▸», «+», Delete, renaming and the eye (cards 17.1, 17.6,
 * 17.11, 17.15).
 */
import { describe, it, expect } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { withConsole } from "../../../../../tests/helpers/sim-console";
import { buildTree, rowOf, type TreeItem } from "../tree/tree-model";
import {
  consoleAction, consoleRowMenu, defaultConsoleBox, hiddenAction, insertConsoleItems, LAST_MODE, NO_SCENE, PLACED, renameAction,
  type ConsoleAction,
} from "../console/console-actions";
import { consoleOf } from "../document/consoles";
import type { Selection } from "../document/selection";
import type { MenuDividerEntry, MenuEntry } from "../window/menus";

const section = (root: TreeItem, label: string) => root.children!.find((c) => c.label === label)!;
const labels = (entries: (MenuEntry | MenuDividerEntry)[]) => entries.map((e) => (e.kind === "divider" ? "—" : e.label));
const device = (s: Scenario) => s.variants[0].id;
const start = (s: Scenario) => s.variants[0].start;
/** Carries out an action as the window does, the confirmation accepted. */
const done = (s: Scenario, a: ConsoleAction | null) => {
  if (!a || a.kind === "select") throw new Error("no change");
  return a.run(s);
};

describe("К2, task 2: the tree", () => {
  it("«Поля» hold placed fields, «Атрибуты системы» the rest with their initial values, then «Консоли»", () => {
    const s = withConsole();
    const root = buildTree(s);
    const order = root.children!.map((c) => c.label);
    expect(order.slice(0, 4)).toEqual(["Поля", "Атрибуты системы", "Консоли", "Операции"]);
    const fields = section(root, "Поля");
    expect(fields.children!.some((r) => r.label === "Имя устройства")).toBe(false);
    const attrs = section(root, "Атрибуты системы");
    expect(attrs.children!.map((r) => [r.label, r.meta])).toEqual([
      ["Имя устройства", "= router"], ["Текущий интерфейс", undefined], ["eth0: IP-адрес", undefined],
    ]);
    expect(attrs.add).toBe("attributeMenu");
    expect(Number(fields.meta) + Number(attrs.meta)).toBe(s.fields!.length);
  });

  it("a console holds «Режимы» with the start mode and the prompt, «Команды» with subcommands under their command", () => {
    const root = buildTree(withConsole());
    const consoles = section(root, "Консоли");
    expect(consoles).toMatchObject({ meta: "1", add: "console" });
    const c = consoles.children![0];
    expect(c).toMatchObject({ label: "Консоль маршрутизатора", meta: "режимов 4", menu: true });
    const [modes, commands] = c.children!;
    expect(modes).toMatchObject({ label: "Режимы", meta: "4", add: "consoleMode" });
    expect(modes.children!.map((r) => [r.label, r.meta, r.icon])).toEqual([
      ["Пользователь", "router>", "circle-play"], ["Привилегированный", "router#", "circle-dot"], ["Настройка", "router(config)#", "circle-dot"],
      ["Интерфейс", "router(config-if)#", "circle-dot"],
    ]);
    expect(commands).toMatchObject({ label: "Команды", meta: "7", add: "consoleCommand" });
    const configure = commands.children!.find((r) => r.label === "configure")!;
    expect(configure).toMatchObject({ meta: "подкоманда 1", add: "consoleCommand", mono: true });
    expect(configure.children!.map((r) => r.label)).toEqual(["terminal"]);
    const ping = commands.children!.find((r) => r.label === "ping")!;
    expect(ping).toMatchObject({ icon: "regex" });
    expect(ping.add).toBeUndefined();
  });

  it("a scene holds its console places in «Консоли» beside «Поля», with the eye and the input mark", () => {
    const s = withConsole();
    const row = rowOf(buildTree(s), { kind: "consolePlace", device: device(s), scene: start(s), console: "router" })!;
    expect(row).toMatchObject({ label: "Консоль маршрутизатора", hidden: false, editable: true, menu: true });
    const hidden = done(s, hiddenAction(row.sel, false))!;
    expect(rowOf(buildTree(hidden), row.sel)!.hidden).toBe(true);
  });
});

describe("К2, task 2: menus and actions", () => {
  it("«Вставка › Консоль ▸»: the consoles for the shown scene — one already there disabled — and «Новая консоль»", () => {
    const s = withConsole();
    const here = insertConsoleItems(s, device(s), start(s));
    expect(labels(here)).toEqual(["Консоль маршрутизатора", "—", "Новая консоль"]);
    expect((here[0] as MenuEntry).disabled).toBe(PLACED);
    const none = insertConsoleItems(s, device(s), undefined);
    expect((none[0] as MenuEntry).disabled).toBe(NO_SCENE);
    const other = s.variants[0].scenes.find((x) => x.id !== start(s))!.id;
    const placed = done(s, consoleAction(s, "placeConsole", "router", null, { device: device(s), scene: other }))!;
    const box = defaultConsoleBox(s.variants[0].screen);
    expect(placed.variants[0].scenes.find((x) => x.id === other)!.consoles).toEqual([{ console: "router", ...box }]);
  });

  it("«Новая консоль», «+» of «Режимы» and «Команды», a subcommand on a command row", () => {
    const s = withConsole();
    const a = consoleAction(s, "newConsole", undefined, null)!;
    expect(a).toMatchObject({ kind: "apply", select: { kind: "console", console: "console-1" } });
    const m = consoleAction(s, "addConsoleMode", undefined, { kind: "console", console: "router" })!;
    expect(m).toMatchObject({ select: { kind: "console", console: "router", mode: "mode-1" } });
    const c = consoleAction(s, "addConsoleCommand", undefined, { kind: "console", console: "router" })!;
    expect(c).toMatchObject({ select: { kind: "consoleCommand", console: "router", command: "cmd-1" } });
    const sub = consoleAction(s, "addSubcommand", undefined, { kind: "consoleCommand", console: "router", command: "configure/terminal" })!;
    expect(sub).toMatchObject({ select: { kind: "consoleCommand", console: "router", command: "configure/cmd-1" } });
  });

  it("row menus: the last mode cannot go, a command by an expression has no subcommands", () => {
    let s = withConsole();
    for (const id of ["priv", "config", "iface"]) s = done(s, consoleAction(s, "delete", undefined, { kind: "console", console: "router", mode: id }))!;
    const mode = consoleRowMenu(s, { kind: "console", console: "router", mode: "user" })!;
    expect(labels(mode.entries)).toEqual(["Сделать начальным", "Переименовать", "—", "Удалить"]);
    expect((mode.entries[0] as MenuEntry).disabled).toBe(true);
    expect((mode.entries[3] as MenuEntry).disabled).toBe(LAST_MODE);
    const ping = consoleRowMenu(s, { kind: "consoleCommand", console: "router", command: "ping" })!;
    expect((ping.entries[0] as MenuEntry).disabled).toBeTruthy();
    const first = consoleRowMenu(s, { kind: "consoleCommand", console: "router", command: "enable" })!;
    expect((first.entries.find((e) => e.kind === "item" && e.command === "moveUp") as MenuEntry).disabled).toBe(true);
    const place = consoleRowMenu(s, { kind: "consolePlace", device: device(s), scene: start(s), console: "router" })!;
    expect(labels(place.entries)).toEqual(["Открыть описание", "Открыть граф", "—", "Убрать со сцены"]);
  });

  it("Delete asks first when it takes more than the row (card 17.7)", () => {
    const s = withConsole();
    const del = (w: Selection) => consoleAction(s, "delete", undefined, w);
    expect(del({ kind: "console", console: "router" })!.kind).toBe("ask");
    expect(del({ kind: "consoleCommand", console: "router", command: "interface" })!.kind).toBe("ask");
    expect(del({ kind: "consoleCommand", console: "router", command: "ls" })!.kind).toBe("apply");
    expect(del({ kind: "console", console: "router", mode: "priv" })!.kind).toBe("ask");
    const bare = done(s, consoleAction(s, "addConsoleMode", undefined, { kind: "console", console: "router" }))!;
    expect(consoleAction(bare, "delete", undefined, { kind: "console", console: "router", mode: "mode-1" })!.kind).toBe("apply");
    expect(del({ kind: "consolePlace", device: device(s), scene: start(s), console: "router" })!.kind).toBe("apply");
    expect(consoleOf(done(s, del({ kind: "console", console: "router" }))!, "router")).toBeUndefined();
  });

  it("renaming: a console, a mode, a command — a command name is one word", () => {
    const s = withConsole();
    expect(consoleOf(done(s, renameAction(s, { kind: "console", console: "router" }, " R1 "))!, "router")!.title).toBe("R1");
    const m = done(s, renameAction(s, { kind: "console", console: "router", mode: "user" }, "Гость"))!;
    expect(consoleOf(m, "router")!.modes[0].title).toBe("Гость");
    expect(renameAction(s, { kind: "consoleCommand", console: "router", command: "enable" }, "en able")).toBeNull();
    const c = done(s, renameAction(s, { kind: "consoleCommand", console: "router", command: "enable" }, "en"))!;
    expect(consoleOf(c, "router")!.commands![0].name).toBe("en");
    expect(consoleAction(s, "openConsoleDef", undefined, { kind: "consolePlace", device: device(s), scene: start(s), console: "router" }))
      .toEqual({ kind: "select", where: { kind: "console", console: "router" } });
  });
});

describe("К2, task 2: «Режимы» and «Команды» are rows of their own", () => {
  it("selected, they carry «+»: a mode, a command", () => {
    const s = withConsole();
    const modes: Selection = { kind: "section", section: "consoleModes", console: "router" };
    const commands: Selection = { kind: "section", section: "consoleCommands", console: "router" };
    expect(rowOf(buildTree(s), modes)).toMatchObject({ label: "Режимы", add: "consoleMode" });
    expect(rowOf(buildTree(s), commands)).toMatchObject({ label: "Команды", add: "consoleCommand" });
    expect(consoleAction(s, "addConsoleMode", undefined, modes)).toMatchObject({ select: { kind: "console", console: "router", mode: "mode-1" } });
    expect(consoleAction(s, "addConsoleCommand", undefined, commands)).toMatchObject({ select: { kind: "consoleCommand", command: "cmd-1" } });
  });
});
