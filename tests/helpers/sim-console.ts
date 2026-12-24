/**
 * @module tests/helpers/sim-console
 * @description A console for the sim tests (stage К1, PLAN_sim_console_k1.md): the router console of the contract's
 * example (exchange-format.md, section 3.9) — four modes, an interface attribute, a password prompt — placed on the
 * start scene of the Э1 example; and the documented console example `docs/specs/sim-scenario/example-console` (task 9).
 */
import fs from "node:fs";
import path from "node:path";
import type { ConsoleDef, Scenario } from "@shared/sim/contract";
import { exampleE1 } from "./sim-example";

/** A PRD-57 rule set of one regular expression. */
export const rule = (value: string) => ({ answerKind: "text" as const, join: "any" as const, rules: [{ kind: "text" as const, match: "regex" as const, value }] });

/** The router console of the contract's example: four modes, an interface attribute, a password prompt. */
export function router(): ConsoleDef {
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
        commands: [{ command: "ip/address", branches: [{ when: { all: [{ field: "cur-if", check: rule("^eth0$") }, { not: { arg: "mask", check: rule("^0\\.") } }] }, effects: [{ set: "ip0", value: "{{arg.address}}" }] }] }],
        unavailable: { effects: [{ print: "% Not in interface mode", stream: "err" }] },
      },
    ],
    everywhere: [{ command: "clear", branches: [{ effects: [{ clear: "console:router" }] }] }],
  };
}

/** The Э1 example with the router console placed on its start scene and three attributes. */
export function withConsole(mutate: (s: Scenario) => void = () => {}): Scenario {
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


/** Path of the console example (stage К1, task 9), relative to the repository root. */
export const CONSOLE_EXAMPLE_PATH = "docs/specs/sim-scenario/example-console/scenario.json";

/** The console example «Настройка интерфейса маршрутизатора», as the format describes it. */
export function exampleConsole(): Scenario {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), CONSOLE_EXAMPLE_PATH), "utf8")) as Scenario;
}
