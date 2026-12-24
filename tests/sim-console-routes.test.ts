/**
 * @module tests/sim-console-routes
 * @description Routes and the optimum over a console (stage К1, PLAN_sim_console_k1.md, task 7; exchange-format.md,
 * section 9; v2-design.md, subsection 2.2, decision 130): a milestone on a console command with a mode and without
 * one, a trap on a command, a goal check on the mode of a console — in the live run and in the optimum search, which
 * counts only lines and answers and takes both truths of what the participant types.
 */
import { describe, expect, it } from "vitest";
import { createRun } from "@shared/sim/engine";
import { optimumOf, routeCost, type PathSearch } from "@shared/sim/optimum";
import { playable } from "@shared/sim/variant";
import { SCENARIO_FORMAT, type Goal, type Route, type Scenario } from "@shared/sim/contract";
import { router } from "./helpers/sim-console";

const found = (s: PathSearch) => {
  if (s.status !== "found") throw new Error(`ожидался путь, получено ${s.status}`);
  return s;
};

/** One scene with the router console and a «Готово» button that ends the run. */
function scenario(routes: Route[], goal: Goal, mutate: (s: Scenario) => void = () => {}): Scenario {
  const s = {
    format: SCENARIO_FORMAT,
    version: 3,
    kind: "control",
    meta: { title: "Консоль", task: "Настроить адрес" },
    media: [],
    fields: [
      { id: "hostname", title: "Имя устройства", kind: "text", fill: "effect", initial: "router" },
      { id: "cur-if", title: "Текущий интерфейс", kind: "text", fill: "effect" },
      { id: "ip0", title: "eth0: IP-адрес", kind: "text", fill: "effect" },
    ],
    operations: [],
    goal,
    consoles: [router()],
    variants: [{
      id: "d", title: "Монитор", preset: "custom", type: "desktop", screen: { w: 800, h: 600 },
      start: "term", routes,
      scenes: [{
        id: "term",
        consoles: [{ console: "router", x: 0, y: 0, w: 700, h: 400 }],
        zones: [{ id: "done", x: 700, y: 500, w: 90, h: 40, branches: [{ effects: [{ finish: {} }] }] }],
      }],
    }],
  } as unknown as Scenario;
  mutate(s);
  return s;
}

const route = (milestones: Route["milestones"], extra: Partial<Route> = {}): Route =>
  ({ id: "cli", title: "Командная строка", rating: 1, milestones, ...extra });
const ipSet: Goal = { checks: [{ when: { filled: ["ip0"] } }] };
const LINES = ["enable", "cisco", "configure terminal", "interface eth0", "ip address 10.0.0.1 255.255.255.0"];

describe("оптимум по строкам консоли", () => {
  it("строки и ответ стоят по command, ↑↓ и Tab не считаются: пять строк и кнопка — 6", () => {
    const play = playable(scenario([route([{ id: "m1", on: { console: "router", command: "ip/address" } }])], ipSet));
    const s = found(routeCost(play, play.routes[0]));
    expect(s.cost).toBe(6);
    expect(s.steps.map((x) => x.action)).toEqual([
      "console:router/enable", "answer:router", "console:router/configure/terminal", "console:router/interface",
      "console:router/ip/address", "done",
    ]);
  });

  it("проверка цели на режим консоли: недостижимый режим — пути нет; «end» во всех режимах — поиск находит и обход пароля", () => {
    const inPriv: Goal = { checks: [{ when: { all: [{ filled: ["ip0"] }, { console: "router", mode: "priv" }] } }] };
    const ms = [{ id: "m1", on: { console: "router", command: "ip/address" } }] as Route["milestones"];
    expect(routeCost(playable(scenario([route(ms)], inPriv)), route(ms)).status).toBe("none");
    const withEnd = scenario([route(ms)], inPriv, (s) => {
      s.consoles![0].commands!.push({ id: "end", name: "end" });
      s.consoles![0].everywhere!.push({ command: "end", branches: [{ effects: [{ mode: "priv" }] }] });
    });
    const play = playable(withEnd);
    // «end» works in the user mode too: it skips the password, then returns from the interface — 6, not 7.
    const walk = found(routeCost(play, play.routes[0]));
    expect(walk.cost).toBe(6);
    expect(walk.steps.map((x) => x.action)).toEqual([
      "console:router/end", "console:router/configure/terminal", "console:router/interface", "console:router/ip/address",
      "console:router/end", "done",
    ]);
  });

  it("веха с режимом, где команда недоступна, и ловушка на команде на пути — маршрут не пройти", () => {
    const wrongMode = playable(scenario([route([{ id: "m1", on: { console: "router", command: "ip/address", mode: "config" } }])], ipSet));
    expect(routeCost(wrongMode, wrongMode.routes[0]).status).toBe("none");
    const trapped = playable(scenario([route([{ id: "m1", on: { console: "router", command: "ip/address" } }], {
      traps: [{ scene: "term", on: { console: "router", command: "enable" }, error: "Без пароля" }],
    })], ipSet));
    expect(routeCost(trapped, trapped.routes[0]).status).toBe("none");
  });

  it("условие строки на вехе: поиск выбирает истину сам, оптимум — тот же путь", () => {
    const play = playable(scenario([route([{
      id: "m1", on: { console: "router", command: "interface" }, when: { arg: "name", check: { answerKind: "text", join: "any", rules: [{ kind: "text", match: "regex", value: "^eth0$" }] } },
    }])], ipSet));
    expect(optimumOf(play).best?.cost).toBe(6);
  });
});

describe("маршрут в прогоне: вехи и ловушки на командах консоли", () => {
  const play = (s: Scenario) => {
    const run = createRun(s, { now: () => 0 });
    for (const l of LINES) run.sendLine("router", l);
    run.click(745, 520);
    return run;
  };

  it("веха без режима и веха с режимом засчитаны; маршрут пройден, цель достигнута", () => {
    const run = play(scenario([
      route([{ id: "m1", on: { console: "router", command: "enable" } }, { id: "m2", on: { console: "router", command: "ip/address", mode: "iface" } }]),
    ], { checks: [{ when: { all: [{ filled: ["ip0"] }, { console: "router", mode: "iface" }] } }] }));
    const r = run.result();
    expect(r.outcome).toBe("success");
    expect(run.routes()[0].passed).toEqual(["m1", "m2"]);
    expect(r.events.find((e) => e.type === "command" && e.command === "ip/address")).toMatchObject({ step: "progress" });
  });

  it("условие вехи с «не» (решение 2026-12-23): interface eth1 веху не засчитывает, interface eth0 — засчитывает", () => {
    const ms: Route["milestones"] = [{ id: "m1", on: { console: "router", command: "interface" }, when: { not: { line: "eth1" } } }];
    const pass = (line: string) => {
      const run = createRun(scenario([route(ms)], ipSet), { now: () => 0 });
      for (const l of ["enable", "cisco", "configure terminal", line]) run.sendLine("router", l);
      return run.routes()[0].passed;
    };
    expect(pass("interface eth1")).toEqual([]);
    expect(pass("interface eth0")).toEqual(["m1"]);
  });

  it("ловушка на команде консоли — провал маршрута с её ошибкой", () => {
    const run = createRun(scenario([route([{ id: "m1", on: { console: "router", command: "ip/address" } }], {
      traps: [{ scene: "term", on: { console: "router", command: "enable", mode: "user" }, error: "Без пароля" }],
    })], ipSet), { now: () => 0 });
    run.sendLine("router", "enable");
    expect(run.result().events.find((e) => e.type === "command")).toMatchObject({ step: "foul" });
  });
});
