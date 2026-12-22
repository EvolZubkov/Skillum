/**
 * @module tests/sim-console-protocol
 * @description The console in the run protocol (stage К1, PLAN_sim_console_k1.md, task 5; result-format.md,
 * section 9): the letters `r`, `n`, `N`, `u` of codec version 4, the secret answer by its branch only, and the
 * replay that restores modes, branches, errors and counters from the lines alone.
 */
import { describe, expect, it } from "vitest";
import { createRun } from "@shared/sim/engine";
import { decodeProtocol, encodeProtocol } from "@shared/sim/protocol-codec";
import { replayRun } from "@shared/sim/replay";
import { protocolRows } from "@shared/sim/protocol-rows";
import { playable } from "@shared/sim/variant";
import type { SimEvent, SimResult } from "@shared/sim/contract";
import { withConsole } from "./helpers/sim-console";

/** A run through every kind of console input, on a clock the test moves. */
function played(): { scenario: ReturnType<typeof withConsole>; result: SimResult } {
  const scenario = withConsole((s) => {
    s.consoles![0].everywhere!.push({ command: "ls", branches: [{ effects: [{ print: "a" }, { print: "b", delayMs: 400 }] }] });
  });
  const clock = { at: 0 };
  const run = createRun(scenario, { now: () => clock.at });
  const step = (ms: number) => { clock.at += ms; run.tick(); };
  run.sendLine("router", "foo"); step(100);
  run.sendLine("router", "enable"); step(100);
  run.consoleKey("router", "Ctrl+C"); step(100);
  run.sendLine("router", "enable"); step(100);
  run.sendLine("router", "nope"); step(100);
  run.sendLine("router", "enable"); step(100);
  run.sendLine("router", "cisco"); step(100);
  run.consoleKey("router", "ArrowUp"); step(100);
  run.consoleKey("router", "Tab", "conf"); step(100);
  run.sendLine("router", "configure terminal"); step(100);
  run.sendLine("router", "interface eth0"); step(100);
  run.sendLine("router", "ip address 10.0.0.1 255.255.255.0"); step(100);
  run.sendLine("router", "ls"); step(100);
  run.consoleKey("router", "Ctrl+C"); step(500);
  run.consoleKey("router", "Ctrl+L"); step(100);
  run.exit();
  return { scenario, result: run.result() };
}

describe("консоль в протоколе", () => {
  it("строки, ответы и клавиши консоли пишутся буквами версии 4; скрытый ответ — только номер ветки", () => {
    const { result } = played();
    const text = encodeProtocol(result.events, result.durationMs);
    expect(text.startsWith("4;")).toBe(true);
    expect(text).toContain("rrouter=foo@");
    expect(text).toContain("Nrouter@");
    expect(text).toContain("nrouter#-1@");
    expect(text).toContain("nrouter#0@");
    expect(text).not.toContain("cisco");
    expect(text).toContain("rrouter=ip%20address%2010.0.0.1%20255.255.255.0@");
    expect(text).toContain("urouter=U@");
    expect(text).toContain("urouter=T@");
    expect(text).toContain("urouter=C@");
    expect(text).toContain("urouter=L@");
  });

  it("декодер читает буквы консоли и отклоняет их в строке младшей версии", () => {
    const decoded = decodeProtocol("4;rrouter=ls%20-a@0;nrouter=yes@a;nrouter#2@1;Nrouter@1;urouter=D@1;z@1");
    expect(decoded?.events).toEqual([
      { t: 0, type: "command", scene: "", console: "router", mode: "", line: "ls -a" },
      { t: 10, type: "answer", scene: "", console: "router", line: "yes" },
      { t: 11, type: "answer", scene: "", console: "router", branch: 2 },
      { t: 12, type: "answer", scene: "", console: "router", cancelled: true },
      { t: 13, type: "consolekey", scene: "", console: "router", key: "ArrowDown" },
    ]);
    expect(decodeProtocol("3;rrouter=ls@0")).toBeNull();
    expect(decodeProtocol("4;urouter=Q@0")).toBeNull();
    expect(decodeProtocol("4;nrouter@0")).toBeNull();
  });

  it("протокол без консоли пишется прежней версией", () => {
    expect(encodeProtocol([{ t: 0, type: "exit" }], 0).startsWith("1;")).toBe(true);
  });

  it("переигрывание декодированного протокола восстанавливает режимы, ветки, ошибки и счётчики", () => {
    const { scenario, result } = played();
    const decoded = decodeProtocol(encodeProtocol(result.events, result.durationMs))!;
    const verdict = replayRun(scenario, { ...result, events: decoded.events, durationMs: decoded.durationMs });
    expect(verdict.consistent).toBe(true);
    expect(verdict.result.counts).toEqual(result.counts);
    expect(verdict.result.cost).toBe(result.cost);
    expect(verdict.result.fields).toEqual(result.fields);
    const pick = (events: SimEvent[]) => events.filter((e) => e.type === "command" || e.type === "answer");
    expect(pick(verdict.result.events)).toEqual(pick(result.events));
  });

  it("строки протокола прогона: неразобранная строка — отказ без стоимости, скрытый ответ не показывается, смена режима видна", () => {
    const { scenario, result } = played();
    const rows = protocolRows(result.events, playable(scenario));
    const foo = rows.find((r) => r.action.endsWith(": foo"))!;
    expect(foo).toMatchObject({ tag: { text: "отказ" }, cost: "—", via: "набор" });
    expect(rows.some((r) => r.action.includes("ответ скрыт → «Привилегированный»"))).toBe(true);
    expect(rows.some((r) => r.action.includes("cisco"))).toBe(false);
    expect(rows.find((r) => r.action.includes("interface eth0"))).toMatchObject({ cost: "1" });
    const soft = withConsole((s) => { s.consoles![0].parseFault = false; });
    const soft2 = protocolRows([{ t: 0, type: "command", scene: "", console: "router", mode: "user", line: "foo", error: "unknown" }], playable(soft));
    expect(soft2[0]).toMatchObject({ tag: { text: "ошибка" }, cost: "1" });
  });

  it("ответ без открытого запроса и подделанные счётчики — протокол не сходится", () => {
    const { scenario, result } = played();
    const answer: SimEvent = { t: 1, type: "answer", scene: "", console: "router", line: "x" };
    expect(replayRun(scenario, { ...result, events: [answer] }).consistent).toBe(false);
    expect(replayRun(scenario, { ...result, counts: { ...result.counts, blocked: 0 } }).consistent).toBe(false);
    expect(replayRun(scenario, result).consistent).toBe(true);
  });
});
