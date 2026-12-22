/**
 * @module tests/sim-console-schema
 * @description The shape of a console in scenario contract version 3 (stage К1, PLAN_sim_console_k1.md, task 1):
 * `scenario.schema.json` takes a console with its dictionary, modes, commands of every mode, a console place on a
 * scene and the console reactions and conditions (exchange-format.md, sections 3.9, 5.6, 6.1, 6.2, 9), and rejects
 * what the format does not describe. The model checks of consoles are task 4.
 */
import { describe, it, expect } from "vitest";
import { validateScenario } from "@shared/sim/validate";
import type { ConsoleDef, Scenario } from "@shared/sim/contract";
import { archiveFilesOf, exampleE1 } from "./helpers/sim-example";

const rule = (value: string) => ({ answerKind: "text" as const, join: "any" as const, rules: [{ kind: "text" as const, match: "regex" as const, value }] });

/** The router console of the contract's example: four modes, an interface attribute, a password prompt. */
function router(): ConsoleDef {
  return {
    id: "router",
    title: "Консоль маршрутизатора",
    prompt: "{{hostname}}>",
    banner: "[b]Router[/]",
    caseSensitive: false,
    parseFault: true,
    completion: "commands",
    look: { font: "Consolas", size: 14, background: "#101010", color: "#E0E0E0", ok: "#3FB950", err: "#F85149" },
    unavailable: "% Invalid input detected",
    commands: [
      { id: "enable", name: "enable", summary: "Привилегированный режим" },
      { id: "configure", name: "configure", sub: [{ id: "terminal", name: "terminal" }] },
      { id: "interface", name: "interface", aliases: ["int"], args: [{ id: "name", title: "<имя>", required: true }] },
      {
        id: "ip", name: "ip", sub: [{ id: "address", name: "address", args: [{ id: "address", required: true }, { id: "mask", required: true }] }],
      },
      { id: "ls", name: "ls", flags: [{ id: "all", short: "a", long: "all" }, { id: "count", short: "n", value: true, choices: ["1", "5"] }], conflicts: [["all", "count"]] },
      { id: "ping", name: "ping", pattern: "^ping (?<host>\\S+)$", capture: { host: "cur-if" } },
      { id: "clear", name: "clear" },
    ],
    modes: [
      {
        id: "user", title: "Пользователь", start: true,
        commands: [{
          command: "enable",
          branches: [{
            effects: [{
              ask: {
                text: "Password:", secret: true,
                branches: [{ when: { matches: rule("^cisco$") }, effects: [{ mode: "priv" }] }],
                otherwise: [{ print: "% Bad secrets", stream: "err" }],
                cancel: [],
              },
            }],
          }],
        }],
        at: { x: 40, y: 40 },
      },
      { id: "priv", title: "Привилегированный", prompt: "{{hostname}}#", commands: [{ command: "configure/terminal", branches: [{ effects: [{ mode: "config" }] }] }] },
      {
        id: "config", title: "Настройка", prompt: "{{hostname}}(config)#",
        commands: [{
          command: "interface",
          branches: [{ when: { arg: "name", check: rule("^(eth0|eth1)$") }, effects: [{ set: "cur-if", value: "{{arg.name}}" }, { mode: "iface" }] }],
          otherwise: [{ print: "% Invalid interface {{arg.name}}", stream: "err" }],
        }],
      },
      {
        id: "iface", title: "Интерфейс", prompt: "{{hostname}}(config-if)#",
        commands: [{ command: "ip/address", branches: [{ when: { all: [{ field: "cur-if", is: "eth0" }, { not: { flag: "all" } }] }, effects: [{ set: "ip0", value: "{{arg.address}}" }] }] }],
        unavailable: { effects: [{ print: "% Not in interface mode", stream: "err" }] },
      },
    ],
    everywhere: [{ command: "clear", branches: [{ effects: [{ clear: "console:router" }] }] }],
  };
}

/** The Э1 example with the router console placed on its start scene and three attributes. */
function withConsole(mutate: (s: Scenario) => void = () => {}): Scenario {
  const s = exampleE1();
  s.fields = [
    ...(s.fields ?? []),
    { id: "hostname", title: "Имя устройства", kind: "text", fill: "effect", initial: "router" },
    { id: "cur-if", title: "Текущий интерфейс", kind: "text", fill: "effect" },
    { id: "ip0", title: "eth0: IP-адрес", kind: "text", fill: "effect" },
  ];
  s.consoles = [router()];
  const start = s.variants[0].scenes.find((x) => x.id === s.variants[0].start)!;
  start.consoles = [{ console: "router", x: 10, y: 10, w: 600, h: 300, editable: true }];
  mutate(s);
  return s;
}

const schemaErrors = (s: Scenario) => validateScenario(s, { mode: "archive", files: archiveFilesOf(s) }).errors;

describe("консоль в схеме сценария", () => {
  it("описание консоли, режимы, место на сцене, реакции и условия консоли принимаются", () => {
    const errors = schemaErrors(withConsole());
    expect(errors.filter((e) => /не описано форматом|недопусти|ожидается|не по шаблону|нет обязательного/.test(e))).toEqual([]);
  });

  it("цель читает режим консоли, веха стоит на команде консоли", () => {
    const errors = schemaErrors(withConsole((s) => {
      s.goal!.checks.push({ title: "Вышел из настройки", when: { console: "router", mode: "priv" } });
      const v = s.variants[0];
      v.routes = [...(v.routes ?? []), { id: "cli", title: "Через консоль", rating: 1, milestones: [{ id: "c1", on: { console: "router", command: "interface", mode: "config" }, when: { arg: "name", check: rule("^eth0$") } }] }];
    }));
    expect(errors.filter((e) => /не описано форматом|недопусти|ожидается|не по шаблону|нет обязательного/.test(e))).toEqual([]);
  });

  it("неизвестное поле консоли, неверный вид дополнения и консоль без режимов — ошибки схемы", () => {
    const unknown = schemaErrors(withConsole((s) => { (s.consoles![0] as unknown as Record<string, unknown>).shell = "bash"; }));
    expect(unknown.some((e) => e.includes("поле «shell» не описано форматом"))).toBe(true);
    const completion = schemaErrors(withConsole((s) => { (s.consoles![0] as unknown as Record<string, unknown>).completion = "everything"; }));
    expect(completion.some((e) => e.includes("«everything» недопустимо"))).toBe(true);
    const noModes = schemaErrors(withConsole((s) => { s.consoles![0].modes = []; }));
    expect(noModes.some((e) => e.includes("нужно не меньше 1"))).toBe(true);
  });

  it("место консоли без рамки и очистка чужого объекта — ошибки схемы", () => {
    const noFrame = schemaErrors(withConsole((s) => {
      const start = s.variants[0].scenes.find((x) => x.id === s.variants[0].start)!;
      start.consoles = [{ console: "router" } as never];
    }));
    expect(noFrame.some((e) => e.includes("нет обязательного поля «w»"))).toBe(true);
    const clear = schemaErrors(withConsole((s) => { s.consoles![0].everywhere = [{ command: "clear", branches: [{ effects: [{ clear: "menu:file" }] }] }]; }));
    expect(clear.some((e) => e.includes("«menu:file»"))).toBe(true);
  });
});
