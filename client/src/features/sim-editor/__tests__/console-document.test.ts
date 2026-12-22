/**
 * @module features/sim-editor/__tests__/console-document
 * @description Stage К2, task 1 (PLAN_sim_console_k2.md): the document commands of consoles — the console, its places,
 * modes, dictionary, scopes and arrows — on the router console of the contract's example, and what a deleted or
 * renamed field does to the consoles (cards 17.1–17.15).
 */
import { describe, it, expect } from "vitest";
import type { ConsoleDef, Effect, Scenario } from "@shared/sim/contract";
import { validateScenario } from "@shared/sim/validate";
import { archiveFilesOf } from "../../../../../tests/helpers/sim-example";
import { withConsole } from "../../../../../tests/helpers/sim-console";
import {
  addArg, addCommand, addConsole, addFlag, addMode, addScope, addTransition, attributes, commandPaths, commandScopes,
  commandUses, consoleOf, consolePlaces, isAttribute, makeEverywhere, modeOf, moveArg, moveBranch, moveCommand,
  placeConsole, removeArg, removeBranch, removeCommand, removeConsole, removeConsolePlace, removeFlag, removeMode,
  removeScope, setArg, setBranchMode, setCommand, setConsole, setConsolePlace, setFlag, setMode, setStartMode,
} from "../document/consoles";
import { deleteField, renameFieldId } from "../document/fields";
import { referencesTo } from "../document/references";
import { referenceLines } from "../inspector/field-facts";

const errors = (s: Scenario) => validateScenario(s, { mode: "archive", files: archiveFilesOf(s) }).issues
  .filter((i) => i.level === "error").map((i) => i.message);
const router = (s: Scenario): ConsoleDef => consoleOf(s, "router")!;
const device = (s: Scenario) => s.variants[0].id;
const startScene = (s: Scenario) => s.variants[0].start;
const json = (x: unknown) => JSON.stringify(x);

describe("К2, task 1: the console", () => {
  it("adds a console with one start mode, numbered among the others", () => {
    const s = withConsole();
    const a = addConsole(s);
    const c = consoleOf(a.scenario, a.id)!;
    expect(a.id).toBe("console-1");
    expect(c.modes).toEqual([{ id: "mode-1", title: "Режим", start: true }]);
    const b = addConsole(a.scenario);
    expect(b.id).toBe("console-2");
    expect(consoleOf(b.scenario, b.id)!.title).toBe("Консоль 2");
    expect(errors(b.scenario)).toEqual([]);
  });

  it("changes and removes properties of the description", () => {
    const s = setConsole(withConsole(), "router", { title: "R1", banner: undefined, completion: "all" })!;
    expect(router(s).title).toBe("R1");
    expect(router(s)).not.toHaveProperty("banner");
    expect(router(s).completion).toBe("all");
    expect(setConsole(s, "nope", { title: "x" })).toBeNull();
  });

  it("removes a console with its places, focus entries and every reaction and condition naming it", () => {
    const s = withConsole((x) => {
      const sc = x.variants[0].scenes.find((y) => y.id === x.variants[0].start)!;
      sc.focus = { order: ["console:router"], initial: "console:router" };
      sc.onEnter = {
        branches: [
          { when: { console: "router", mode: "priv" }, effects: [{ print: "hi", console: "router" }, { goto: sc.id }] },
          { effects: [{ show: "console:router" }, { mode: "priv", console: "router" }, { clear: "console:router" }] },
        ],
      };
    });
    const r = removeConsole(s, "router")!;
    expect(r.consoles).toBeUndefined();
    const sc = r.variants[0].scenes.find((y) => y.id === r.variants[0].start)!;
    expect(sc.consoles).toBeUndefined();
    expect(sc.focus).toEqual({ order: [] });
    expect(sc.onEnter!.branches![0].effects).toEqual([{ goto: sc.id }]);
    expect(sc.onEnter!.branches![0].when).toEqual({ all: [] });
    expect(sc.onEnter!.branches![1].effects).toEqual([]);
    expect(removeConsole(r, "router")).toBeNull();
  });
});

describe("К2, task 1: places", () => {
  it("puts a console on a scene once, edits and takes the place off", () => {
    const s = removeConsolePlace(withConsole(), device(withConsole()), startScene(withConsole()), "router")!;
    expect(consolePlaces(s, "router")).toEqual([]);
    const p = placeConsole(s, device(s), startScene(s), "router", { x: 1, y: 2, w: 300, h: 200 })!;
    expect(consolePlaces(p, "router")).toEqual([{ device: device(s), scene: startScene(s) }]);
    expect(placeConsole(p, device(s), startScene(s), "router", { x: 0, y: 0, w: 10, h: 10 })).toBeNull();
    const e = setConsolePlace(p, device(s), startScene(s), "router", { hidden: true, editable: undefined })!;
    const place = e.variants[0].scenes.find((x) => x.id === startScene(s))!.consoles![0];
    expect(place).toEqual({ console: "router", x: 1, y: 2, w: 300, h: 200, hidden: true });
  });

  it("taking a place off drops the scene's reactions showing or hiding it", () => {
    const s = withConsole((x) => {
      const sc = x.variants[0].scenes.find((y) => y.id === x.variants[0].start)!;
      sc.onEnter = { branches: [{ effects: [{ show: "console:router" }, { print: "ok", console: "router" }] }] };
    });
    const r = removeConsolePlace(s, device(s), startScene(s), "router")!;
    const sc = r.variants[0].scenes.find((y) => y.id === startScene(s))!;
    expect(sc.onEnter!.branches![0].effects).toEqual([{ print: "ok", console: "router" }]);
  });
});

describe("К2, task 1: modes", () => {
  it("adds a mode, renames it, keeps one start mode", () => {
    const a = addMode(withConsole(), "router", { x: 10, y: 20 })!;
    expect(a.id).toBe("mode-1");
    expect(modeOf(router(a.scenario), a.id)).toEqual({ id: "mode-1", title: "Режим", at: { x: 10, y: 20 } });
    expect(setMode(a.scenario, "router", a.id, { title: "  " })).toBeNull();
    const n = setMode(a.scenario, "router", a.id, { title: " Отладка ", prompt: "#" })!;
    expect(modeOf(router(n), a.id)!.title).toBe("Отладка");
    const st = setStartMode(n, "router", "priv")!;
    expect(router(st).modes.filter((m) => m.start).map((m) => m.id)).toEqual(["priv"]);
    expect(setStartMode(st, "router", "priv")).toBeNull();
  });

  it("removes a mode with the arrows into it and the conditions on it; never the last one", () => {
    const s = withConsole((x) => {
      const sc = x.variants[0].scenes.find((y) => y.id === x.variants[0].start)!;
      sc.onEnter = { branches: [{ when: { console: "router", mode: "priv" }, effects: [{ mode: "priv", console: "router" }, { mode: "user", console: "router" }] }] };
    });
    const r = removeMode(s, "router", "priv")!;
    const c = router(r);
    expect(c.modes.map((m) => m.id)).toEqual(["user", "config", "iface"]);
    // The prompt of `enable` led into «priv»: its branch is left without the reaction.
    const ask = (c.modes[0].commands![0].branches![0].effects[0] as Extract<Effect, { ask: unknown }>).ask;
    expect(ask.branches![0].effects).toEqual([]);
    const sc = r.variants[0].scenes.find((y) => y.id === startScene(s))!;
    expect(sc.onEnter!.branches![0]).toEqual({ when: { all: [] }, effects: [{ mode: "user", console: "router" }] });
    const start = removeMode(s, "router", "user")!;
    expect(router(start).modes[0]).toMatchObject({ id: "priv", start: true });
    let one = s;
    for (const m of ["priv", "config", "iface"]) one = removeMode(one, "router", m)!;
    expect(removeMode(one, "router", "user")).toBeNull();
  });
});

describe("К2, task 1: the dictionary", () => {
  it("adds commands and subcommands with free ids and names", () => {
    const a = addCommand(withConsole(), "router")!;
    expect(a.path).toBe("cmd-1");
    const b = addCommand(a.scenario, "router")!;
    expect(router(b.scenario).commands!.slice(-2).map((x) => x.name)).toEqual(["command", "command2"]);
    const sub = addCommand(b.scenario, "router", "configure")!;
    expect(sub.path).toBe("configure/cmd-3");
    expect(commandPaths(router(sub.scenario))).toContain("configure/cmd-3");
    expect(addCommand(b.scenario, "router", "nope")).toBeNull();
  });

  it("edits and moves a command; an empty name is refused", () => {
    const s = withConsole();
    expect(setCommand(s, "router", "enable", { name: " " })).toBeNull();
    const n = setCommand(s, "router", "configure/terminal", { name: "t", aliases: ["term"] })!;
    expect(router(n).commands!.find((x) => x.id === "configure")!.sub![0]).toEqual({ id: "terminal", name: "t", aliases: ["term"] });
    const m = moveCommand(s, "router", "clear", 0)!;
    expect(router(m).commands![0].id).toBe("clear");
    expect(moveCommand(m, "router", "clear", 0)).toBeNull();
  });

  it("deleting a command takes its arrows and commands on the spot from every mode, subcommands included", () => {
    const s = withConsole();
    expect(commandUses(router(s), "configure")).toBe(1);
    const r = removeCommand(s, "router", "configure")!;
    expect(router(r).commands!.some((x) => x.id === "configure")).toBe(false);
    expect(modeOf(router(r), "priv")!.commands).toBeUndefined();
    const e = removeCommand(s, "router", "clear")!;
    expect(router(e).everywhere).toBeUndefined();
    expect(removeCommand(e, "router", "clear")).toBeNull();
  });

  it("flags: added, edited, deleted with their conflicts and conditions", () => {
    const s = withConsole((x) => {
      x.consoles![0].modes[0].commands!.push({ command: "ls", branches: [{ when: { flag: "all" }, effects: [] }] });
    });
    const a = addFlag(s, "router", "ls")!;
    expect(a.id).toBe("flag-1");
    expect(addFlag(s, "router", "ping")).toBeNull();
    const v = setFlag(a.scenario, "router", "ls", "count", { value: undefined })!;
    expect(router(v).commands!.find((x) => x.id === "ls")!.flags![1]).toEqual({ id: "count", short: "n" });
    const r = removeFlag(s, "router", "ls", "all")!;
    const ls = router(r).commands!.find((x) => x.id === "ls")!;
    expect(ls.flags!.map((f) => f.id)).toEqual(["count"]);
    expect(ls.conflicts).toBeUndefined();
    expect(router(r).modes[0].commands![1].branches![0].when).toEqual({ all: [] });
  });

  it("arguments: added, moved, «остаток строки» only on the last, deleted with their conditions", () => {
    const s = withConsole();
    const a = addArg(s, "router", "ip/address")!;
    expect(a.id).toBe("arg-1");
    expect(setArg(a.scenario, "router", "ip/address", "address", { rest: true })).toBeNull();
    const rest = setArg(a.scenario, "router", "ip/address", "arg-1", { rest: true })!;
    const moved = moveArg(rest, "router", "ip/address", "arg-1", 0)!;
    const args = router(moved).commands!.find((x) => x.id === "ip")!.sub![0].args!;
    expect(args.map((x) => x.id)).toEqual(["arg-1", "address", "mask"]);
    expect(args[0]).not.toHaveProperty("rest");
    const r = removeArg(s, "router", "ip/address", "mask")!;
    expect(router(r).modes[3].commands![0].branches![0].when).toEqual({ field: "cur-if", check: expect.anything() });
  });
});

describe("К2, task 1: scopes and arrows", () => {
  it("adds a scope on the spot or as an arrow; a mode already holding the command is refused", () => {
    const s = withConsole();
    const a = addScope(s, "router", "priv", "ls")!;
    expect(modeOf(router(a), "priv")!.commands!.at(-1)).toEqual({ command: "ls", branches: [{ effects: [] }] });
    expect(addScope(a, "router", "priv", "ls")).toBeNull();
    const arrow = addScope(s, "router", "priv", "enable", "user")!;
    expect(modeOf(router(arrow), "priv")!.commands!.at(-1)!.branches![0].effects).toEqual([{ mode: "user" }]);
    expect(commandScopes(router(arrow), "enable")).toEqual(["user", "priv"]);
    const ev = addScope(s, "router", { everywhere: true }, "ls")!;
    expect(commandScopes(router(ev), "ls")).toEqual([{ everywhere: true }]);
    expect(removeScope(ev, "router", { everywhere: true }, "ls")).not.toBeNull();
  });

  it("an arrow on a command already in the mode is its next branch; branches are retargeted, moved, removed", () => {
    const s = withConsole();
    const t = addTransition(s, "router", "config", "interface", "priv")!;
    expect(t.branch).toBe(1);
    const mc = modeOf(router(t.scenario), "config")!.commands![0];
    expect(mc.branches!.map((b) => b.effects)).toEqual([[{ set: "cur-if", value: "{{arg.name}}" }, { mode: "iface" }], [{ mode: "priv" }]]);
    const spot = setBranchMode(t.scenario, "router", "config", "interface", 1, null)!;
    expect(modeOf(router(spot), "config")!.commands![0].branches![1].effects).toEqual([]);
    const moved = moveBranch(t.scenario, "router", "config", "interface", 1, "user")!;
    expect(modeOf(router(moved), "user")!.commands!.at(-1)).toEqual({ command: "interface", branches: [{ effects: [{ mode: "priv" }] }] });
    const gone = removeBranch(s, "router", "priv", "configure/terminal", 0)!;
    expect(modeOf(router(gone), "priv")!.commands).toBeUndefined();
    // The command had «иначе»: an arrow without a condition beside it is what the checks report (card 17.9).
    expect(errors(t.scenario)).toEqual(["Консоль «Консоль маршрутизатора»: режим «Настройка», команда interface: при ветке без условия «иначе» не бывает"]);
  });

  it("«Во всех режимах» takes the command out of single modes", () => {
    const s = addScope(withConsole(), "router", "priv", "ls")!;
    const e = makeEverywhere(s, "router", "ls")!;
    expect(modeOf(router(e), "priv")!.commands!.some((x) => x.command === "ls")).toBe(false);
    expect(router(e).everywhere!.map((x) => x.command)).toEqual(["clear", "ls"]);
    expect(makeEverywhere(e, "router", "ls")).toBeNull();
  });
});

describe("К2, task 1: attributes and field references in consoles", () => {
  it("an attribute is a field without a place", () => {
    const s = withConsole();
    expect(isAttribute(s, "hostname")).toBe(true);
    expect(attributes(s).map((f) => f.id)).toEqual(["hostname", "cur-if", "ip0"]);
  });

  it("renaming a field rewrites captures, prompts and the substitutions of texts", () => {
    const s = withConsole((x) => {
      x.consoles![0].commands!.find((c) => c.id === "interface")!.args![0].capture = "cur-if";
      (x.consoles![0].modes[0].commands![0].branches![0].effects[0] as Extract<Effect, { ask: unknown }>).ask = { text: "Interface:", field: "cur-if" };
    });
    const r = renameFieldId(s, "cur-if", "iface-name")!;
    const text = json(r.scenario.consoles);
    expect(text).not.toContain("cur-if");
    expect(router(r.scenario).commands!.find((c) => c.id === "ping")!.capture).toEqual({ host: "iface-name" });
    const h = renameFieldId(s, "hostname", "host")!;
    expect(router(h.scenario).prompt).toBe("{{host}}>");
    expect(modeOf(router(h.scenario), "iface")!.prompt).toBe("{{host}}(config-if)#");
    // `{{arg.<id>}}` is not a field.
    expect(json(h.scenario.consoles)).toContain("{{arg.name}}");
    expect(errors(r.scenario)).toEqual([]);
  });

  it("deleting a field clears the consoles: conditions, reactions, prompts, captures", () => {
    const s = withConsole((x) => {
      (x.consoles![0].modes[0].commands![0].branches![0].effects[0] as Extract<Effect, { ask: unknown }>).ask = { text: "Interface:", field: "cur-if" };
    });
    const refs = referencesTo(s, { kind: "field", field: "cur-if" });
    expect(refs.map((r) => r.where.kind).sort()).toEqual(["consoleCommand", "consoleCommand", "consoleCommand", "consoleDict"]);
    const lines = referenceLines(s, refs, "field").map((l) => `${l.title}: ${l.desc}`);
    expect(lines).toContain("Команда «ping» в словаре консоли «Консоль маршрутизатора»: Значение команды больше не запишется в поле");
    expect(lines.some((l) => l.startsWith("Команда «enable» в режиме «Пользователь»") && l.includes("Ответ на вопрос в консоли"))).toBe(true);
    const d = deleteField(s, "cur-if")!;
    expect(json(d.consoles)).not.toContain("cur-if");
    expect(router(d).commands!.find((c) => c.id === "ping")).not.toHaveProperty("capture");
  });
});
