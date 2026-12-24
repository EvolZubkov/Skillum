/**
 * @module features/sim-editor/__tests__/console-transition
 * @description Stage К2, task 6 (PLAN_sim_console_k2.md): the properties of an arrow and of a command on the spot —
 * the switch of a mode command with conditions over the line, the console, the fields and the attributes, the
 * reactions `mode` and `set`, «иначе» (cards 17.9, 17.10); the editor of output with markup, templates and «Как
 * выглядит сейчас» (17.12); the editor of a prompt with the secret input and the branches of the answer (17.13); the
 * own trap of a mode.
 */
import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Effect, Scenario } from "@shared/sim/contract";
import { rule, withConsole } from "../../../../../tests/helpers/sim-console";
import {
  consoleOf, moveScope, retargetTransition, scopeSlot, setScopeCommand,
} from "../document/consoles";
import { addBranch, addEffect, askSlot, cancelSlot, editList, listSlot, setBranchWhen } from "../document/reactions";
import { editorReducer, initEditorState } from "../document/editor-state";
import type { Selection } from "../document/selection";
import { previewLines, wrapMarkup } from "../console/effect-editors";
import { ModePanel } from "../console/mode-panel";
import { ASK_CAPTION, BARE_CASE, EDGE_CAPTION, HERE_CAPTION, ScopePanel, scopeCaption } from "../console/scope-panel";
import {
  atomKind, atomKinds, consoleRxScope, effectKind, effectKinds, effectLineIn, newAtom, newEffectIn, valueParams,
} from "../reactions/reactions-model";

const router = (s: Scenario) => consoleOf(s, "router")!;
const mode = (s: Scenario, id: string) => router(s).modes.find((m) => m.id === id)!;

describe("К2, task 6: the commands of the document", () => {
  it("a mode command is a holder of reactions: branches, conditions and reactions go through the common commands", () => {
    const s = withConsole();
    const slot = scopeSlot("router", "priv", "configure/terminal");
    const a = addBranch(s, slot, { when: { flag: "all" }, effects: [] })!;
    expect(a.index).toBe(0);
    const b = setBranchWhen(a.scenario, slot, 0, { line: "^conf t$" })!;
    const c = addEffect(b, slot, 0, { print: "ok" })!;
    expect(mode(c, "priv").commands![0]).toEqual({
      command: "configure/terminal",
      branches: [{ when: { line: "^conf t$" }, effects: [{ print: "ok" }] }, { effects: [{ mode: "config" }] }],
    });
    // A branch without a condition is the last one: no «иначе» beside it.
    expect(editList(c, slot, "otherwise", (l) => [...l, { print: "% no" }])).toBeNull();
    const iface = scopeSlot("router", "config", "interface");
    const d = editList(s, iface, "otherwise", (l) => [...l, { print: "% no" }])!;
    expect(mode(d, "config").commands![0].otherwise).toEqual([{ print: "% Invalid interface {{arg.name}}", stream: "err" }, { print: "% no" }]);
  });

  it("the prompt of `enable`: its branches and Ctrl+C are holders too", () => {
    const s = withConsole();
    const list = listSlot(scopeSlot("router", "user", "enable"), 0);
    const a = addBranch(s, askSlot(list, 0), { when: { blank: true }, effects: [{ print: "% empty" }] })!;
    const ask = (x: Scenario) => (mode(x, "user").commands![0].branches![0].effects[0] as Extract<Effect, { ask: unknown }>).ask;
    expect(ask(a.scenario).branches).toEqual([
      { when: { matches: rule("^cisco$") }, effects: [{ mode: "priv" }] },
      { when: { blank: true }, effects: [{ print: "% empty" }] },
    ]);
    const b = cancelSlot(list, 0)(a.scenario, (l) => [...l, { print: "^C" }])!;
    expect(ask(b).cancel).toEqual([{ print: "^C" }]);
    expect(ask(cancelSlot(list, 0)(b, () => [])!).cancel).toBeUndefined();
  });

  it("«Команда», «Из режима» and «В режим» of an arrow", () => {
    const s = withConsole();
    const a = setScopeCommand(s, "router", "config", "interface", "ls")!;
    expect(mode(a, "config").commands![0].command).toBe("ls");
    // The mode already holds the command: refused.
    expect(setScopeCommand(s, "router", "iface", "ip/address", "ip/address")).toBeNull();
    const b = moveScope(s, "router", "config", "interface", "priv")!;
    expect(mode(b, "config").commands).toBeUndefined();
    expect(mode(b, "priv").commands!.map((x) => x.command)).toEqual(["configure/terminal", "interface"]);
    expect(moveScope(s, "router", "config", "interface", "config")).toBeNull();
    const c = retargetTransition(s, "router", "user", "enable", "priv", "config")!;
    const ask = mode(c, "user").commands![0].branches![0].effects[0] as Extract<Effect, { ask: unknown }>;
    expect(ask.ask.branches![0].effects).toEqual([{ mode: "config" }]);
    expect(retargetTransition(s, "router", "user", "enable", "priv", "nope")).toBeNull();
  });
});

describe("К2, task 6: what the switch offers at a console command", () => {
  it("the kinds of a condition: the line, the console, the fields and the attributes; a prompt — over the answer", () => {
    expect(atomKinds(false, undefined, "console").map((k) => k.title)).toEqual([
      "Флаг", "Значение аргумента", "Строка", "Режим консоли", "Значение поля", "Значение атрибута",
    ]);
    expect(atomKinds(false, undefined, "ask").map((k) => k.title)).toEqual(["Совпадает с правилом", "Ответ пустой"]);
    const s = withConsole();
    const ls = { console: "router", command: "ls" };
    expect(newAtom(s, undefined, "flag", undefined, ls)).toEqual({ flag: "all" });
    expect(newAtom(s, undefined, "arg", undefined, ls)).toEqual({ arg: "count", check: { answerKind: "text", join: "any", rules: [] } });
    expect(newAtom(s, undefined, "flag", undefined, { console: "router", command: "enable" })).toBeNull();
    expect(newAtom(s, undefined, "mode", undefined, ls)).toEqual({ console: "router", mode: "user" });
    expect(newAtom(s, undefined, "attr", undefined, ls)).toEqual({ field: "hostname", check: { answerKind: "text", join: "any", rules: [] } });
    const attr = (id: string) => ["hostname", "cur-if", "ip0"].includes(id);
    expect(atomKind({ field: "cur-if", check: rule("x") }, attr)).toBe("attr");
    expect(atomKind({ arg: "name", check: rule("x") })).toBe("arg");
    expect(valueParams(router(s).commands![2])).toEqual([{ value: "name", label: "<имя>" }]);
    expect(valueParams(router(s).commands!.find((x) => x.id === "ping"))).toEqual([{ value: "host", label: "(?<host>)" }]);
  });

  it("the reactions of a console command: the console ones first, their first values and their lines", () => {
    const s = withConsole();
    const scope = consoleRxScope(s, { console: "router", command: "interface", mode: "config" });
    expect(effectKinds(scope).slice(0, 4)).toEqual(["print", "ask", "screen", "mode"]);
    expect(scope.scenes.length).toBeGreaterThan(0);
    expect(newEffectIn(s, scope, "mode")).toEqual({ mode: "user" });
    expect(newEffectIn(s, scope, "screen")).toEqual({ clear: "console:router" });
    expect(effectKind({ clear: "console:router" })).toBe("screen");
    expect(effectLineIn(s, scope, { print: "% Invalid interface {{arg.name}}", stream: "err" })).toBe("вывести, ошибки: % Invalid interface {{arg.name}}");
    expect(effectLineIn(s, scope, { set: "cur-if", value: "{{arg.name}}" })).toBe("вписать: Текущий интерфейс ← {{arg.name}}");
    expect(effectLineIn(s, scope, { ask: { text: "Password:", secret: true } })).toBe("спросить, скрытый ввод: Password:");
    expect(effectLineIn(s, scope, { mode: "iface", delayMs: 300 })).toBe("перейти в режим «Интерфейс», через 0,3 с");
  });

  it("output: markup around the selection, the preview with the start values", () => {
    expect(wrapMarkup("hostname router", 9, 15, "b")).toEqual({ text: "hostname [b]router[/]", caret: 18 });
    expect(wrapMarkup("ab", 1, 1, "err")).toEqual({ text: "a[err][/]b", caret: 6 });
    const s = withConsole();
    const lines = previewLines(s, "hostname [ok]{{hostname}}[/]\nif {{arg.name}}", [{ value: "name", label: "<имя>" }]);
    expect(lines).toEqual([
      [{ text: "hostname ", styles: [] }, { text: "router", styles: ["ok"] }],
      [{ text: "if <имя>", styles: [] }],
    ]);
  });
});

/** The panel of a graph command over a live document. */
function LiveScope(p: { s: Scenario; sel: Extract<Selection, { kind: "consoleScope" }>; log: string[]; onDoc?: (s: Scenario) => void }) {
  const [doc, setDoc] = useState(p.s);
  const [sel, setSel] = useState(p.sel);
  const apply = (label: string, run: (d: Scenario) => Scenario | null) => {
    setDoc((d) => {
      const n = run(d);
      if (!n) return d;
      p.log.push(label);
      p.onDoc?.(n);
      return n;
    });
  };
  return <ScopePanel scenario={doc} console={router(doc)} sel={sel} apply={apply} onSelect={(x) => { if (x.kind === "consoleScope") setSel(x); }} />;
}

describe("К2, task 6: the properties of an arrow and of a command on the spot", () => {
  it("the arrow `interface`: the condition on the argument, the reactions, «иначе — остаётся в «Настройка»»", () => {
    const log: string[] = [];
    let doc = withConsole();
    render(<LiveScope s={doc} sel={{ kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" }} log={log} onDoc={(d) => { doc = d; }} />);
    expect(screen.getByText("Выполняется, если")).toBeTruthy();
    expect(screen.getByText("иначе — остаётся в «Настройка»")).toBeTruthy();
    expect(screen.getByText("вписать: Текущий интерфейс ← {{arg.name}}")).toBeTruthy();
    expect(screen.getByText("перейти в режим «Интерфейс»")).toBeTruthy();
    expect(screen.getByText("вывести, ошибки: % Invalid interface {{arg.name}}")).toBeTruthy();
    expect(document.querySelector('[data-branch="1"]')!.classList.contains("is-marked")).toBe(true);
    // «Добавить реакцию» under «иначе» adds an output and opens its editor.
    const elseCase = screen.getByText("иначе — остаётся в «Настройка»").closest(".tb-simed-sw__case") as HTMLElement;
    fireEvent.click(within(elseCase).getByRole("button", { name: "Добавить реакцию" }));
    expect(mode(doc, "config").commands![0].otherwise).toEqual([{ print: "% Invalid interface {{arg.name}}", stream: "err" }, { print: "" }]);
    const pop = screen.getByRole("dialog", { name: "Реакция" });
    expect(within(pop).getByLabelText("Как выглядит сейчас")).toBeTruthy();
    fireEvent.change(within(pop).getByLabelText("Текст"), { target: { value: "% bad {{hostname}}" } });
    fireEvent.blur(within(pop).getByLabelText("Текст"));
    expect(mode(doc, "config").commands![0].otherwise![1]).toEqual({ print: "% bad {{hostname}}" });
    expect(within(pop).getByLabelText("Как выглядит сейчас").textContent).toBe("% bad router");
    fireEvent.click(within(pop).getByRole("button", { name: "Ошибки" }));
    expect(mode(doc, "config").commands![0].otherwise![1]).toEqual({ print: "% bad {{hostname}}", stream: "err" });
    expect(log).toEqual(["Добавить реакцию", "Изменить вывод", "Изменить поток"]);
  });

  it("«В режим» turns the arrow; «Из режима» moves the command", () => {
    const log: string[] = [];
    let doc = withConsole();
    render(<LiveScope s={doc} sel={{ kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" }} log={log} onDoc={(d) => { doc = d; }} />);
    fireEvent.click(within(screen.getByLabelText("В режим")).getByRole("button"));
    fireEvent.click(screen.getByRole("option", { name: "Привилегированный" }));
    expect(mode(doc, "config").commands![0].branches![0].effects[1]).toEqual({ mode: "priv" });
    fireEvent.click(within(screen.getByLabelText("Из режима")).getByRole("button"));
    fireEvent.click(screen.getByRole("option", { name: "Пользователь" }));
    expect(mode(doc, "user").commands!.map((x) => x.command)).toEqual(["enable", "interface"]);
    expect(log).toEqual(["Изменить конец перехода", "Изменить начало перехода"]);
  });

  it("the arrow `enable` asks a password: the editor of the prompt and its branches", () => {
    const log: string[] = [];
    let doc = withConsole();
    render(<LiveScope s={doc} sel={{ kind: "consoleScope", console: "router", mode: "user", command: "enable", to: "priv" }} log={log} onDoc={(d) => { doc = d; }} />);
    fireEvent.click(screen.getByText("спросить, скрытый ввод: Password:"));
    const pop = screen.getByRole("dialog", { name: "Реакция" });
    expect(within(pop).getByRole("checkbox", { name: "Скрытый ввод" })).toHaveProperty("checked", true);
    expect(within(pop).queryByLabelText("По умолчанию")).toBeNull();
    expect(within(pop).getByText("Если ответ")).toBeTruthy();
    expect(within(pop).getByText("иначе — остаётся в «Пользователь»")).toBeTruthy();
    expect(within(pop).getByText("Ctrl+C — остаётся в «Пользователь»")).toBeTruthy();
    expect(within(pop).getByText("вывести, ошибки: % Bad secrets")).toBeTruthy();
    fireEvent.click(within(pop).getByRole("checkbox", { name: "Скрытый ввод" }));
    const ask = () => (mode(doc, "user").commands![0].branches![0].effects[0] as Extract<Effect, { ask: unknown }>).ask;
    expect(ask().secret).toBeUndefined();
    expect(within(pop).getByLabelText("По умолчанию")).toBeTruthy();
    // A reaction of Ctrl+C.
    const cancel = within(pop).getByText("Ctrl+C — остаётся в «Пользователь»").closest(".tb-simed-sw__case") as HTMLElement;
    fireEvent.click(within(cancel).getByRole("button", { name: "Добавить реакцию" }));
    expect(ask().cancel).toEqual([{ print: "" }]);
    expect(log).toEqual(["Изменить скрытый ввод", "Добавить реакцию"]);
  });

  it("a command on the spot: «Режим — не меняется», a condition on an attribute", () => {
    const log: string[] = [];
    render(<LiveScope s={withConsole()} sel={{ kind: "consoleScope", console: "router", mode: "iface", command: "ip/address" }} log={log} />);
    expect(screen.getByText("Интерфейс — не меняется")).toBeTruthy();
    expect(screen.getByText("Значение атрибута")).toBeTruthy();
    expect(screen.getByText("Значение аргумента")).toBeTruthy();
    expect(screen.getByText("вписать: eth0: IP-адрес ← {{arg.address}}")).toBeTruthy();
  });
});

describe("К2, task 13.5: the headings and the caption of the panel (cards 17.12, 17.13)", () => {
  it("a command without a condition reads as one case: «Выполняется, если», «Без условия…», «Реакции»", () => {
    render(<LiveScope s={withConsole()} sel={{ kind: "consoleScope", console: "router", mode: "user", command: "enable", to: "priv" }} log={[]} />);
    const head = screen.getByText(BARE_CASE.title);
    const kase = head.closest(".tb-simed-sw__case") as HTMLElement;
    expect(within(kase).getByText(BARE_CASE.hint)).toBeTruthy();
    expect(within(kase).getByText("Реакции")).toBeTruthy();
    expect(within(kase).getByText("спросить, скрытый ввод: Password:")).toBeTruthy();
    // An arrow that asks speaks of its prompt.
    expect(screen.getByText(ASK_CAPTION)).toBeTruthy();
    expect(screen.queryByText(EDGE_CAPTION)).toBeNull();
  });

  it("an arrow with a condition keeps its branches and speaks of the condition", () => {
    render(<LiveScope s={withConsole()} sel={{ kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" }} log={[]} />);
    expect(screen.queryByText(BARE_CASE.hint)).toBeNull();
    expect(screen.getByText(EDGE_CAPTION)).toBeTruthy();
  });

  it("a command on the spot speaks of attributes only when it writes one", () => {
    render(<LiveScope s={withConsole()} sel={{ kind: "consoleScope", console: "router", mode: "iface", command: "ip/address" }} log={[]} />);
    expect(screen.getByText(HERE_CAPTION)).toBeTruthy();
  });

  it("the caption by case, over the document", () => {
    const s = withConsole();
    expect(scopeCaption(s, { branches: [{ effects: [{ clear: "console:router" }] }] }, false)).toBeUndefined();
    expect(scopeCaption(s, { branches: [{ effects: [{ print: "ok" }] }] }, false)).toBeUndefined();
    expect(scopeCaption(s, { branches: [{ effects: [{ set: "ip0", value: "1" }] }] }, false)).toBe(HERE_CAPTION);
    expect(scopeCaption(s, { branches: [{ effects: [{ mode: "priv" }] }] }, true)).toBe(EDGE_CAPTION);
  });
});

describe("К2, task 6: the selection follows an edited arrow", () => {
  it("an arrow that leads elsewhere stays selected as the new arrow; one that stays — as the command on the spot", () => {
    const s = withConsole();
    const sel: Selection = { kind: "consoleScope", console: "router", mode: "user", command: "enable", to: "priv" };
    const st = { ...initEditorState(s), selection: sel };
    const moved = editorReducer(st, { type: "apply", label: "x", run: (d) => retargetTransition(d, "router", "user", "enable", "priv", "config") });
    expect(moved.selection).toEqual({ ...sel, to: "config" });
    const slot = listSlot(askSlot(listSlot(scopeSlot("router", "user", "enable"), 0), 0), 0);
    const stays = editorReducer(st, { type: "apply", label: "x", run: (d) => slot(d, () => []) });
    expect(stays.selection).toEqual({ kind: "consoleScope", console: "router", mode: "user", command: "enable" });
  });
});

describe("К2, task 6: the own trap of a mode", () => {
  it("lists and adds its reactions", () => {
    let doc = withConsole();
    const out: string[] = [];
    const apply = (label: string, run: (d: Scenario) => Scenario | null) => { const n = run(doc); if (n) { doc = n; out.push(label); } };
    const c = router(doc);
    render(<ModePanel scenario={doc} console={c} mode={c.modes[3]} apply={apply} onSelect={vi.fn()} onAddHere={vi.fn()} onAddOut={vi.fn()} />);
    const trap = screen.getByText("вывести, ошибки: % Not in interface mode").parentElement!.parentElement as HTMLElement;
    fireEvent.click(within(trap).getByRole("button", { name: "Добавить реакцию" }));
    expect(mode(doc, "iface").unavailable).toEqual({ effects: [{ print: "% Not in interface mode", stream: "err" }, { print: "" }] });
    expect(out).toEqual(["Добавить реакцию"]);
  });
});
