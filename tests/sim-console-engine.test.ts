/**
 * @module tests/sim-console-engine
 * @description The console in the run engine (stage К1, PLAN_sim_console_k1.md, task 3; exchange-format.md,
 * sections 3.9, 5.6, 6.1, 8): the session graph — modes, commands of a mode and of every mode, the trap of an
 * unavailable command; captures and `{{arg.<id>}}`; prompts with a secret answer and Ctrl+C; delayed output that
 * locks the input; the screen and history kept across scenes; counters, costs and protocol events of version 4.
 */
import { describe, expect, it } from "vitest";
import { createRun, type SimRun } from "@shared/sim/engine";
import type { Scenario, SimEvent } from "@shared/sim/contract";
import { rule, withConsole } from "./helpers/sim-console";

/** A run on a clock the test moves. */
function start(mutate?: (s: Scenario) => void): { run: SimRun; clock: { at: number } } {
  const clock = { at: 0 };
  const run = createRun(withConsole(mutate), { now: () => clock.at });
  return { run, clock };
}

const view = (run: SimRun) => run.consoleView("router")!;
const texts = (run: SimRun) => view(run).screen.map((l) => (l.kind === "input" ? `${l.prompt} ${l.text}` : l.text));
const consoleEvents = (run: SimRun) =>
  run.result().events.filter((e) => e.type === "command" || e.type === "answer" || e.type === "consolekey") as SimEvent[];

/** Up to the privileged mode through the password prompt. */
function toPriv(run: SimRun): void {
  run.sendLine("router", "enable");
  run.sendLine("router", "cisco");
}

describe("консоль в движке: граф сессии", () => {
  it("консоль появляется в начальном режиме, с баннером и приглашением консоли", () => {
    const { run } = start();
    expect(view(run).mode).toBe("user");
    expect(view(run).prompt).toBe("router>");
    expect(texts(run)).toEqual(["[b]Router[/]"]);
    expect(run.result().version).toBe(4);
  });

  it("неизвестная команда — сбой, ошибка плеера, событие без команды", () => {
    const { run } = start();
    run.sendLine("router", "foo bar");
    expect(texts(run).slice(1)).toEqual(["router> foo bar", "foo: команда не найдена"]);
    expect(run.result().counts.blocked).toBe(1);
    const [e] = consoleEvents(run);
    expect(e).toMatchObject({ type: "command", mode: "user", line: "foo bar", error: "unknown" });
    expect("command" in e && e.command).toBeFalsy();
  });

  it("команда словаря, недоступная в режиме, печатает текст консоли; режим со своей ловушкой — её реакции", () => {
    const { run } = start();
    run.sendLine("router", "configure terminal");
    expect(texts(run).at(-1)).toBe("% Invalid input detected");
    expect(consoleEvents(run)[0]).toMatchObject({ command: "configure/terminal", error: "unavailable" });
    expect(view(run).mode).toBe("user");
    toPriv(run);
    run.sendLine("router", "configure terminal");
    run.sendLine("router", "interface eth0");
    expect(view(run).mode).toBe("iface");
    run.sendLine("router", "enable");
    expect(texts(run).at(-1)).toBe("% Not in interface mode");
    expect(run.result().counts.blocked).toBe(2);
  });

  it("скрытый запрос пароля: неверный — otherwise, верный — смена режима на ответе", () => {
    const { run } = start();
    run.sendLine("router", "enable");
    expect(view(run)).toMatchObject({ asking: true, secret: true, prompt: "Password:" });
    run.sendLine("router", "wrong");
    expect(texts(run).slice(-2)).toEqual(["Password: ", "% Bad secrets"]);
    run.sendLine("router", "enable");
    run.sendLine("router", "cisco");
    expect(view(run).mode).toBe("priv");
    expect(view(run).prompt).toBe("router#");
    const answers = consoleEvents(run).filter((e) => e.type === "answer");
    expect(answers[0]).toEqual({ t: 0, type: "answer", scene: run.scene().id, console: "router", branch: -1 });
    expect(answers[1]).toMatchObject({ branch: 0, next: "priv" });
    expect("line" in answers[1]).toBe(false);
    // Answers are not commands: the history holds the two `enable` lines only.
    expect(run.consoleKey("router", "ArrowUp")).toMatchObject({ kind: "recall", text: "enable" });
  });

  it("захват и {{arg.<id>}} пишут атрибуты; ветка по аргументу и флагу; приглашение подставляет атрибуты", () => {
    const { run } = start();
    toPriv(run);
    run.sendLine("router", "configure terminal");
    run.sendLine("router", "INT ETH1");
    expect(run.value("cur-if")).toBe("ETH1");
    expect(view(run).prompt).toBe("router(config-if)#");
    run.sendLine("router", "ip address 10.0.0.1 255.255.255.0");
    expect(run.value("ip0")).toBe("");
    expect(consoleEvents(run).at(-1)).toMatchObject({ command: "ip/address", branch: -1 });
  });

  it("ветка с условием: interface в своём режиме ставит атрибут и переходит, неверное имя — otherwise", () => {
    const { run } = start((s) => {
      s.consoles![0].modes[3].commands![0].branches![0].when = { field: "cur-if", check: rule("^eth0$") };
    });
    toPriv(run);
    run.sendLine("router", "configure terminal");
    run.sendLine("router", "interface eth9");
    expect(texts(run).at(-1)).toBe("% Invalid interface eth9");
    expect(view(run).mode).toBe("config");
    run.sendLine("router", "interface eth0");
    run.sendLine("router", "ip address 10.0.0.1 255.255.255.0");
    expect(run.value("ip0")).toBe("10.0.0.1");
    expect(consoleEvents(run).filter((e) => e.type === "command").at(-2)).toMatchObject({ command: "interface", branch: 0, next: "iface" });
  });

  it("команда всех режимов очищает экран, история остаётся; Ctrl+L — тоже очистка, без стоимости", () => {
    const { run } = start();
    run.sendLine("router", "foo");
    run.sendLine("router", "clear");
    expect(view(run).screen).toEqual([]);
    run.sendLine("router", "foo");
    const cost = run.result().cost;
    run.consoleKey("router", "Ctrl+L");
    expect(view(run).screen).toEqual([]);
    expect(run.result().cost).toBe(cost);
    expect(run.consoleKey("router", "ArrowUp")).toMatchObject({ text: "foo" });
    expect(run.consoleKey("router", "ArrowUp")).toMatchObject({ text: "clear" });
    expect(run.consoleKey("router", "ArrowDown")).toMatchObject({ text: "foo" });
  });
});

describe("консоль в движке: счёт и стоимость", () => {
  it("строка и ответ — действия стоимостью command; стрелки и Tab — fieldKey без действия; пустая строка — ничего", () => {
    const { run } = start();
    const before = run.result();
    run.sendLine("router", "");
    expect(run.result().cost).toBe(before.cost);
    expect(consoleEvents(run)).toEqual([]);
    toPriv(run);
    const r = run.result();
    expect(r.counts.actions - before.counts.actions).toBe(2);
    expect((r.cost ?? 0) - (before.cost ?? 0)).toBe(2);
    run.consoleKey("router", "ArrowUp");
    run.consoleKey("router", "Tab", "con");
    expect((run.result().cost ?? 0) - (r.cost ?? 0)).toBe(1);
    expect(run.result().counts.actions).toBe(r.counts.actions);
  });

  it("без parseFault неразобранная строка — лишний шаг со стоимостью, не сбой", () => {
    const { run } = start((s) => { s.consoles![0].parseFault = false; });
    run.sendLine("router", "foo");
    const r = run.result();
    expect(r.counts.blocked).toBe(0);
    expect(r.cost).toBe(1);
    expect(consoleEvents(run)[0]).toMatchObject({ error: "unknown", step: "idle" });
  });

  it("веха на команде консоли без режима засчитывается в любом режиме", () => {
    const { run } = start((s) => {
      const v = s.variants[0];
      v.routes = [{ id: "cli", title: "Консоль", rating: 1, milestones: [{ id: "c1", on: { console: "router", command: "enable" } }] }];
    });
    run.sendLine("router", "enable");
    expect(consoleEvents(run)[0]).toMatchObject({ command: "enable", step: "progress" });
  });
});

describe("консоль в движке: запрос, вывод с задержкой, Ctrl+C, сцены", () => {
  it("Ctrl+C в запросе отменяет его реакциями cancel; на приглашении — сбрасывает строку", () => {
    const { run } = start((s) => {
      const ask = s.consoles![0].modes[0].commands![0].branches![0].effects[0];
      if ("ask" in ask) ask.ask.cancel = [{ print: "отменено" }];
    });
    run.sendLine("router", "enable");
    run.consoleKey("router", "Ctrl+C");
    expect(view(run).asking).toBe(false);
    expect(texts(run).slice(-2)).toEqual(["Password: ^C", "отменено"]);
    expect(consoleEvents(run).at(-1)).toMatchObject({ type: "answer", cancelled: true });
    run.consoleKey("router", "Ctrl+C", "show ru");
    expect(texts(run).at(-1)).toBe("router> show ru^C");
    expect(consoleEvents(run).at(-1)).toMatchObject({ type: "consolekey", key: "Ctrl+C" });
  });

  it("переигрывание скрытого ответа по номеру ветки", () => {
    const { run } = start();
    run.sendLine("router", "enable");
    expect(run.answerBranch("router", 0)).toMatchObject({ kind: "console" });
    expect(view(run).mode).toBe("priv");
  });

  it("вывод с задержкой блокирует ввод; Ctrl+C прерывает остаток вывода, прочие отложенные реакции идут", () => {
    const { run, clock } = start((s) => {
      s.consoles![0].everywhere!.push({
        command: "ls",
        branches: [{ effects: [{ print: "one" }, { print: "two", delayMs: 500 }, { print: "three", delayMs: 1000 }, { set: "cur-if", value: "done", delayMs: 1500 }] }],
      });
    });
    run.sendLine("router", "ls");
    expect(view(run).locked).toBe(true);
    expect(run.sendLine("router", "foo")).toBeNull();
    clock.at = 600;
    run.tick();
    expect(texts(run).slice(-2)).toEqual(["one", "two"]);
    run.consoleKey("router", "Ctrl+C");
    expect(view(run).locked).toBe(false);
    clock.at = 2000;
    run.tick();
    expect(texts(run).slice(-1)).toEqual(["^C"]);
    expect(run.value("cur-if")).toBe("done");
  });

  it("экран, режим и отложенный вывод консоли переживают смену сцены", () => {
    let other = "";
    const { run, clock } = start((s) => {
      const v = s.variants[0];
      other = v.scenes.find((x) => x.id !== v.start)!.id;
      v.scenes.find((x) => x.id === other)!.consoles = [{ console: "router", x: 0, y: 0, w: 400, h: 200 }];
      s.consoles![0].commands!.push({ id: "go", name: "go" });
      s.consoles![0].everywhere!.push({ command: "go", branches: [{ effects: [{ goto: other }, { print: "later", delayMs: 300 }] }] });
    });
    toPriv(run);
    run.sendLine("router", "go");
    expect(run.scene().id).toBe(other);
    expect(view(run).mode).toBe("priv");
    clock.at = 400;
    run.tick();
    expect(texts(run).at(-1)).toBe("later");
    expect(texts(run).filter((x) => x === "[b]Router[/]")).toHaveLength(1);
  });

  it("Tab дополняет команды, доступные в режиме; второй Tab печатает список", () => {
    const { run } = start((s) => {
      s.consoles![0].commands!.push({ id: "exit", name: "exit" }, { id: "exec", name: "exec" });
      s.consoles![0].everywhere!.push({ command: "exit" }, { command: "exec" });
    });
    expect(run.consoleKey("router", "Tab", "en")).toMatchObject({ text: "enable " });
    expect(run.consoleKey("router", "Tab", "con")).toMatchObject({ text: "con", matches: [] });
    expect(run.consoleKey("router", "Tab", "e")).toMatchObject({ text: "e", matches: ["enable", "exit", "exec"] });
    run.consoleKey("router", "Tab", "e");
    expect(texts(run).slice(-2)).toEqual(["router> e", "enable   exit   exec"]);
    toPriv(run);
    expect(run.consoleKey("router", "Tab", "configure t")).toMatchObject({ text: "configure terminal " });
  });

  it("скрытая консоль и консоль вне сцены ввода не принимают", () => {
    const { run } = start((s) => {
      s.variants[0].scenes.find((x) => x.id === s.variants[0].start)!.consoles![0].hidden = true;
    });
    expect(run.sendLine("router", "enable")).toBeNull();
    expect(run.consoleKey("router", "ArrowUp")).toBeNull();
  });
});
