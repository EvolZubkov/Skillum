/**
 * @module tests/sim-player-console
 * @description The console window of the DOM player (stage К1, PLAN_sim_console_k1.md, task 6;
 * `shared/sim/console-view`) in jsdom: the window at its place with the merged look, the banner with markup, a line
 * sent by Enter and its echo, the history on ↑, Tab completion, a secret prompt, delayed output that hides the input
 * line while the window keeps Ctrl+C, Ctrl+L, a click that is not a miss, an output-only place, and keys that stay
 * out of the scene's bindings.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { mountPlayer, type MountedPlayer } from "@shared/sim/player";
import { consoleLook, DEFAULT_CONSOLE_LOOK, shiftOf } from "@shared/sim/console-view";
import type { Scenario } from "@shared/sim/contract";
import { router, withConsole } from "./helpers/sim-console";

let mounted: MountedPlayer | null = null;
let root: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  root = document.createElement("div");
  document.body.appendChild(root);
});

afterEach(() => {
  mounted?.destroy();
  mounted = null;
  root.remove();
  vi.useRealTimers();
});

function mount(s: Scenario = withConsole()): MountedPlayer {
  mounted = mountPlayer(root, { scenario: s, mediaUrl: (f) => `/m/${f}`, resultDialog: false });
  return mounted;
}

const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel);
const win = () => $(".tbsim__con")!;
const field = () => $<HTMLInputElement>(".tbsim__con-field")!;
const lines = () => [...root.querySelectorAll<HTMLElement>(".tbsim__con-line")].map((n) => n.textContent);

function key(init: KeyboardEventInit, target: EventTarget = field()): KeyboardEvent {
  const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}

/** Type a line into the console and press Enter. */
function enter(text: string): void {
  field().value = text;
  key({ key: "Enter", code: "Enter" });
}

describe("окно консоли в плеере", () => {
  it("окно стоит на своём месте; вид консоли поверх вида сценария поверх умолчаний плеера", () => {
    const s = withConsole((x) => { x.look = { ...x.look, console: { accent: "#123456", size: 30 } }; });
    mount(s);
    expect(win().style.left).toBe("10px");
    expect(win().style.width).toBe("600px");
    expect(win().style.getPropertyValue("--con-bg")).toBe("#101010");
    expect(win().style.getPropertyValue("--con-accent")).toBe("#123456");
    expect(win().style.getPropertyValue("--con-size")).toBe("14px");
    expect(win().style.getPropertyValue("--con-font")).toContain("Consolas");
    expect(consoleLook({ ...router(), look: undefined }, {})).toEqual(DEFAULT_CONSOLE_LOOK);
  });

  it("баннер с разметкой; приглашение режима; строка по Enter — эхо и ответ, поле очищено", () => {
    const p = mount();
    expect(lines()).toEqual(["Router"]);
    expect($(".tbsim__con-line .tbsim__con-s-b")?.textContent).toBe("Router");
    expect($(".tbsim__con-input .tbsim__con-prompt")!.textContent).toBe("router> ");
    field().focus();
    expect(p.run!.focused()).toBe("console:router");
    enter("foo");
    expect(field().value).toBe("");
    expect(lines().slice(1)).toEqual(["router> foo", "foo: команда не найдена"]);
    expect(root.querySelectorAll(".tbsim__con-line")[2].classList.contains("tbsim__con-err")).toBe(true);
    expect(p.run!.result().events.some((e) => e.type === "command")).toBe(true);
  });

  it("↑ возвращает прошлую строку; Tab дополняет имя команды", () => {
    mount();
    enter("foo");
    key({ key: "ArrowUp", code: "ArrowUp" });
    expect(field().value).toBe("foo");
    field().value = "en";
    const e = key({ key: "Tab", code: "Tab" });
    expect(e.defaultPrevented).toBe(true);
    expect(field().value).toBe("enable ");
  });

  it("секретный ответ не виден; Ctrl+C отменяет запрос и печатает ^C", () => {
    const p = mount();
    enter("enable");
    expect($(".tbsim__con-input .tbsim__con-prompt")!.textContent).toBe("Password: ");
    expect(field().classList.contains("is-secret")).toBe(true);
    field().value = "cis";
    key({ key: "c", code: "KeyC", ctrlKey: true });
    expect(lines().at(-1)).toBe("Password: ^C");
    expect(field().value).toBe("");
    expect(field().classList.contains("is-secret")).toBe(false);
    expect(p.run!.consoleView("router")!.asking).toBe(false);
  });

  it("вывод с задержкой прячет строку ввода, клавиатура остаётся у окна, Ctrl+C прерывает вывод", () => {
    const p = mount(withConsole((s) => {
      s.consoles![0].everywhere!.push({ command: "ls", branches: [{ effects: [{ print: "one" }, { print: "two", delayMs: 500 }] }] });
    }));
    field().focus();
    enter("ls");
    expect($(".tbsim__con-input")!.style.display).toBe("none");
    expect(document.activeElement).toBe(win());
    key({ key: "c", code: "KeyC", ctrlKey: true }, win());
    expect(p.run!.consoleView("router")!.locked).toBe(false);
    expect($(".tbsim__con-input")!.style.display).toBe("");
    expect(document.activeElement).toBe(field());
  });

  it("Ctrl+L очищает экран", () => {
    mount();
    enter("foo");
    key({ key: "l", code: "KeyL", ctrlKey: true });
    expect(lines()).toEqual([]);
  });

  it("клик по окну — не промах: каретка в строке ввода, фокус прогона на консоли", () => {
    const p = mount();
    const before = p.run!.result().counts;
    win().dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(p.run!.result().counts).toEqual(before);
    expect(document.activeElement).toBe(field());
    expect(p.run!.focused()).toBe("console:router");
  });

  it("место только для вывода — без строки ввода", () => {
    mount(withConsole((s) => { s.variants[0].scenes.find((x) => x.consoles)!.consoles![0].editable = false; }));
    expect($(".tbsim__con-input")!.style.display).toBe("none");
    expect(lines()).toEqual(["Router"]);
  });

  it("клавиши консоли не доходят до привязок сцены", () => {
    const p = mount();
    const spy = vi.spyOn(p.run!, "key");
    field().focus();
    key({ key: "Escape", code: "Escape" });
    key({ key: "a", code: "KeyA", ctrlKey: true });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("перерисовка экрана консоли", () => {
  it("рост — 0, потеря старых строк по пределу — их число, очистка с новым выводом — заново", () => {
    expect(shiftOf([], ["a"])).toBe(0);
    expect(shiftOf(["a", "b"], ["a", "b", "c"])).toBe(0);
    expect(shiftOf(["a", "b", "c"], ["b", "c", "d"])).toBe(1);
    expect(shiftOf(["a", "b"], [])).toBe(2);
    expect(shiftOf(["a", "b"], ["c"])).toBe(-1);
  });

  // 1100 вводов подряд идут около 4 с и без нагрузки: предел по умолчанию (5 с) ронял тест в полном прогоне.
  it("предел строк: окно держит столько строк, сколько экран прогона", () => {
    const p = mount();
    for (let i = 0; i < 1100; i += 1) enter(`x${i}`);
    expect(root.querySelectorAll(".tbsim__con-line").length).toBe(p.run!.consoleView("router")!.screen.length);
    expect(lines().at(-1)).toBe("x1099: команда не найдена");
  }, 20_000);
});
