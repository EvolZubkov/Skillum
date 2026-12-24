/**
 * @module tests/sim-console-example
 * @description The console example «Настройка интерфейса маршрутизатора» (`docs/specs/sim-scenario/example-console`,
 * stage К1, PLAN_sim_console_k1.md, task 9): the router of the wireframes — four modes, attributes of the system, a
 * password prompt, the route «Настройка через консоль». The archive passes the checks without a remark; the engine
 * walks the route to success; the protocol of the run survives the codec and the replay; the optimum counts the lines.
 */
import { describe, expect, it } from "vitest";
import { createRun, type SimRun } from "@shared/sim/engine";
import { validateScenario } from "@shared/sim/validate";
import { decodeProtocol, encodeProtocol } from "@shared/sim/protocol-codec";
import { replayRun } from "@shared/sim/replay";
import { optimumOf } from "@shared/sim/optimum";
import { playable } from "@shared/sim/variant";
import type { SimEvent } from "@shared/sim/contract";
import { archiveFilesOf } from "./helpers/sim-example";
import { exampleConsole } from "./helpers/sim-console";

const scenario = exampleConsole();

/** The walk of the route: nine lines and the answer to the password prompt. */
const WALK = [
  "enable", "cisco", "configure terminal", "interface eth0", "ip address 10.0.0.1 255.255.255.0", "no shutdown", "end",
  "write memory", "exit",
];

/** A run on a clock the test moves; every line waits out the delayed output before the next. */
function play(lines: string[]): SimRun {
  const clock = { at: 0 };
  const run = createRun(scenario, { now: () => clock.at });
  for (const l of lines) {
    run.sendLine("router", l);
    clock.at += 1000;
    run.tick();
  }
  return run;
}

const view = (run: SimRun) => run.consoleView("router")!;

describe("пример консоли", () => {
  it("архив проходит проверки без ошибок и предупреждений", () => {
    const r = validateScenario(scenario, { mode: "archive", files: archiveFilesOf(scenario) });
    expect(r.issues).toEqual([]);
  });

  it("маршрут «Настройка через консоль»: режимы и приглашения меняются, атрибуты записаны, цель достигнута", () => {
    const run = play(WALK.slice(0, 4));
    expect(view(run).mode).toBe("if");
    expect(view(run).prompt).toBe("router(config-if)#");
    const done = play(WALK);
    const result = done.result();
    expect(result.outcome).toBe("success");
    expect(result.fields).toMatchObject({ cur: "eth0", ip0: "10.0.0.1", mask0: "255.255.255.0", up0: "true", saved: "true" });
    expect(done.routes()[0].passed).toEqual(["m1", "m2", "m3", "m4", "m5", "m6"]);
    expect(view(done).screen.some((l) => l.text.includes("changed state to up"))).toBe(true);
  });

  it("неверный пароль и команда не своего режима — сбои с текстами консоли, путь продолжается", () => {
    const run = play(["enable", "secret", "write memory", ...WALK]);
    const screen = view(run).screen.map((l) => l.text);
    expect(screen).toContain("% Bad secrets");
    expect(screen).toContain("% Invalid input detected at '^' marker.");
    const r = run.result();
    expect(r.outcome).toBe("success");
    expect(r.counts.blocked).toBe(1);
  });

  it("сохранение раньше настройки ломает стрелку маршрута — прогон проваливается", () => {
    const r = play(["enable", "cisco", "write memory"]).result();
    expect(r.outcome).toBe("fail");
    expect(r.goal?.end).toBe("abort");
  });

  it("протокол прогона: кодек версии 4 без пароля, переигрывание сходится", () => {
    const result = play(WALK).result();
    expect(result.version).toBe(4);
    const text = encodeProtocol(result.events, result.durationMs);
    expect(text.startsWith("4;")).toBe(true);
    expect(text).not.toContain("cisco");
    const decoded = decodeProtocol(text)!;
    const verdict = replayRun(scenario, { ...result, events: decoded.events, durationMs: decoded.durationMs });
    expect(verdict.consistent).toBe(true);
    expect(verdict.result.fields).toEqual(result.fields);
    const pick = (events: SimEvent[]) => events.filter((e) => e.type === "command" || e.type === "answer");
    expect(pick(verdict.result.events)).toEqual(pick(result.events));
  });

  it("оптимум — девять строк и ответ: 9 действий, ровно путь маршрута", () => {
    const best = optimumOf(playable(scenario)).best!;
    expect(best.cost).toBe(9);
    expect(best.steps.map((s) => s.action)).toEqual([
      "console:router/enable", "answer:router", "console:router/configure/terminal", "console:router/interface",
      "console:router/ip/address", "console:router/no/shutdown", "console:router/end", "console:router/write/memory",
      "console:router/exit",
    ]);
  });
});
