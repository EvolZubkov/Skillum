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
import { attributeWrites, protocolRows, withWriteRows } from "@shared/sim/protocol-rows";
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

  it("строки протокола прогона по эскизам 17.17 - 17.22: команда, смена режима, причина отказа, ответ на запрос, клавиши", () => {
    const { scenario, result } = played();
    const rows = protocolRows(result.events, playable(scenario));
    const at = (action: string) => rows.find((r) => r.action === action)!;
    expect(at("Команда: foo")).toMatchObject({ tag: { text: "не разобрана: команды нет", tone: "error" }, cost: "—", via: "клавиатура" });
    expect(at("Команда: enable")).toMatchObject({ tag: { text: "Пользователь", tone: "neutral" }, cost: "1" });
    expect(at("Ответ на запрос: отменён")).toMatchObject({ tag: { text: "Ctrl+C", tone: "neutral" }, via: "клавиатура", cost: "—" });
    expect(at("Ответ на запрос: скрыт")).toMatchObject({ tag: { text: "неверный", tone: "error" } });
    expect(at("Ответ на запрос: скрыт → Привилегированный")).toMatchObject({ tag: { text: "верный", tone: "success" }, via: "клавиатура" });
    expect(rows.some((r) => r.action.includes("cisco"))).toBe(false);
    expect(at("Команда: configure terminal")).toMatchObject({ tag: { text: "Привилегированный → Настройка", tone: "accent" } });
    expect(at("Команда: ip address 10.0.0.1 255.255.255.0")).toMatchObject({ tag: { text: "Интерфейс", tone: "neutral" }, cost: "1" });
    expect(at("Клавиша: Tab")).toMatchObject({ tag: { text: "дополнение" } });
    expect(at("Клавиша: ArrowUp")).toMatchObject({ tag: { text: "история" } });
    expect(at("Клавиша: Ctrl+L")).toMatchObject({ cost: "—" });
    expect(at("Клавиша: Ctrl+L").tag).toBeUndefined();
    const soft = withConsole((s) => { s.consoles![0].parseFault = false; });
    const soft2 = protocolRows([{ t: 0, type: "command", scene: "", console: "router", mode: "user", line: "foo", error: "unknown" }], playable(soft));
    expect(soft2[0]).toMatchObject({ tag: { text: "не разобрана: команды нет" }, cost: "1" });
    const iface = protocolRows([{ t: 0, type: "command", scene: "", console: "router", mode: "iface", line: "write", error: "unavailable" }], playable(soft));
    expect(iface[0].tag).toEqual({ text: "нет в режиме «Интерфейс»", tone: "error" });
  });

  it("атрибуты, которые записала строка, — строки «Атрибут …: … записано» после неё, найденные переигрыванием", () => {
    const { scenario, result } = played();
    const view = playable(scenario);
    const writes = attributeWrites(result.events, view);
    const rows = withWriteRows(protocolRows(result.events, view), writes, view);
    const i = rows.findIndex((r) => r.action === "Команда: interface eth0");
    expect(rows[i + 1]).toMatchObject({ action: "Атрибут «Текущий интерфейс»: eth0", tag: { text: "записано", tone: "success" }, via: "", cost: "" });
    const j = rows.findIndex((r) => r.action === "Команда: ip address 10.0.0.1 255.255.255.0");
    expect(rows[j + 1].action).toBe("Атрибут «eth0: IP-адрес»: 10.0.0.1");
    expect(rows[j + 1].time).toBe(rows[j].time);
    // One row per event plus one per write; nothing else moves.
    const added = [...writes.values()].reduce((n, l) => n + l.length, 0);
    expect(rows.length).toBe(result.events.length + added);
    // The protocol itself is untouched: the writes are not in it.
    expect(encodeProtocol(result.events, result.durationMs)).not.toContain("ip0");
  });

  it("строка атрибута — только когда значение стало другим (решение 2026-12-23): повтор того же значения строки не даёт", () => {
    const scenario = withConsole((s) => {
      // «Конфигурация сохранена» — a check box every line of the address writes «нет» into, as in the router example.
      s.fields!.push({ id: "saved", title: "Конфигурация сохранена", kind: "check", fill: "effect" } as never);
      s.fields!.push({ id: "note", title: "Заметка", kind: "text", fill: "effect" } as never);
      const ip = s.consoles![0].modes.find((m) => m.id === "iface")!.commands!.find((c) => c.command === "ip/address")!;
      ip.branches![0].effects.push({ set: "saved", value: false }, { set: "cur-if", value: "eth0" }, { set: "note", value: "" });
    });
    const run = createRun(scenario, { now: () => 0 });
    for (const l of ["enable", "cisco", "configure terminal", "interface eth0", "ip address 10.0.0.1 255.255.255.0", "ip address 10.0.0.1 255.255.255.0", "ip address 10.0.0.2 255.255.255.0"]) run.sendLine("router", l);
    run.exit();
    const { events } = run.result();
    const view = playable(scenario);
    const actions = withWriteRows(protocolRows(events, view), attributeWrites(events, view), view).map((r) => r.action);
    const after = (n: number) => {
      const i = actions.findIndex((a, k) => a.startsWith("Команда: ip address") && actions.slice(0, k).filter((x) => x.startsWith("Команда: ip address")).length === n);
      const next = actions.slice(i + 1);
      return next.slice(0, Math.max(0, next.findIndex((a) => !a.startsWith("Атрибут")))).filter((a) => a.startsWith("Атрибут"));
    };
    // «нет» over an unchecked box, «eth0» over «eth0» and an empty text where there was none are no change.
    expect(after(0)).toEqual(["Атрибут «eth0: IP-адрес»: 10.0.0.1"]);
    expect(after(1)).toEqual([]);
    expect(after(2)).toEqual(["Атрибут «eth0: IP-адрес»: 10.0.0.2"]);
  });

  it("строка без атрибутов в сценарии и прогон без событий — вставок нет", () => {
    const { scenario, result } = played();
    expect(attributeWrites([], playable(scenario)).size).toBe(0);
    const placed = playable(scenario);
    const noAttrs = { ...placed, fields: [] };
    expect(attributeWrites(result.events, noAttrs).size).toBe(0);
  });

  it("ответ без открытого запроса и подделанные счётчики — протокол не сходится", () => {
    const { scenario, result } = played();
    const answer: SimEvent = { t: 1, type: "answer", scene: "", console: "router", line: "x" };
    expect(replayRun(scenario, { ...result, events: [answer] }).consistent).toBe(false);
    expect(replayRun(scenario, { ...result, counts: { ...result.counts, blocked: 0 } }).consistent).toBe(false);
    expect(replayRun(scenario, result).consistent).toBe(true);
  });
});
