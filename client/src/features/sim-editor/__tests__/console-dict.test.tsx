/**
 * @module features/sim-editor/__tests__/console-dict
 * @description Stage К2, task 7 (PLAN_sim_console_k2.md): the view «Словарь» of a console — the table «синтаксис —
 * описание — где действует и что делает», the search, the cross that deletes a command (card 17.7) — and «Где
 * действует» in the properties of a command: the scopes, «Открыть на графе», «Убрать», «Добавить область действия»
 * (card 17.8). A scope is the mode command of the graph, so both views edit one thing.
 */
import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { withConsole } from "../../../../../tests/helpers/sim-console";
import { consoleOf, modeTargets, setScopeTarget } from "../document/consoles";
import type { Selection } from "../document/selection";
import { consoleAction, scopeModeItems } from "../console/console-actions";
import { CommandPanel, scopesSubtitle } from "../console/command-panel";
import { dictCounter, dictTable, NOWHERE, scopeLines, usageText } from "../console/dict-model";
import { DictView } from "../console/dict-view";
import type { MenuEntry } from "../window/menus";

const router = (s: Scenario) => consoleOf(s, "router")!;
const mode = (s: Scenario, id: string) => router(s).modes.find((m) => m.id === id)!;

describe("К2, task 7: what the dictionary shows", () => {
  it("a row per command as typed, with its scopes and what it does there", () => {
    const s = withConsole();
    const rows = dictTable(s, router(s));
    // `configure` and `ip` act through their subcommands: those are the rows.
    expect(rows.map((r) => r.path)).toEqual(["enable", "configure/terminal", "interface", "ip/address", "ls", "ping", "clear"]);
    const by = (p: string) => rows.find((r) => r.path === p)!;
    expect(by("interface").syntax).toBe("interface <имя>");
    expect(by("configure/terminal").syntax).toBe("configure terminal");
    expect(by("enable").summary).toBe("Привилегированный режим");
    expect(by("enable").scopes.map((x) => [x.title, x.does])).toEqual([["Пользователь", "переход в «Привилегированный» · выводит текст · спрашивает пароль"]]);
    expect(by("interface").scopes.map((x) => [x.title, x.does])).toEqual([["Настройка", "переход в «Интерфейс» · пишет: Текущий интерфейс · выводит текст"]]);
    expect(by("ip/address").scopes.map((x) => [x.title, x.does])).toEqual([["Интерфейс", "на месте · пишет: eth0: IP-адрес"]]);
    expect(by("clear").scopes.map((x) => [x.title, x.does])).toEqual([["Во всех режимах", "на месте · очищает экран"]]);
    expect(by("ls").scopes).toEqual([]);
    expect(by("ping").pattern).toBe(true);
    expect(dictCounter(s, router(s))).toBe("команд 7 · режимов 4");
  });

  it("the search finds by the syntax, other names and the description; a subcommand acts where its command does", () => {
    const s = withConsole();
    expect(dictTable(s, router(s), "int").map((r) => r.path)).toEqual(["interface"]);
    expect(dictTable(s, router(s), "привилег").map((r) => r.path)).toEqual(["enable"]);
    const t = withConsole((x) => {
      const c = x.consoles![0];
      c.modes[1].commands!.push({ command: "configure", branches: [{ effects: [] }] });
      c.modes[1].commands = c.modes[1].commands!.filter((m) => m.command !== "configure/terminal");
    });
    const rows = dictTable(t, router(t));
    expect(rows.find((r) => r.path === "configure/terminal")!.via).toBe("configure");
    expect(usageText(t, router(t), "ip/address")).toMatch(/^ip address /);
  });

  it("«Что делает»: on the spot drops every reaction «Режим», another mode turns them, a command that stayed gets one", () => {
    const s = withConsole();
    const here = setScopeTarget(s, "router", "config", "interface")!;
    expect(modeTargets(router(here), mode(here, "config").commands![0])).toEqual([]);
    expect(mode(here, "config").commands![0].branches![0].effects).toEqual([{ set: "cur-if", value: "{{arg.name}}" }]);
    const priv = setScopeTarget(s, "router", "config", "interface", "priv")!;
    expect(modeTargets(router(priv), mode(priv, "config").commands![0])).toEqual(["priv"]);
    // A reaction inside a prompt is one of them.
    const ask = setScopeTarget(s, "router", "user", "enable")!;
    expect(modeTargets(router(ask), mode(ask, "user").commands![0])).toEqual([]);
    const every = setScopeTarget(s, "router", { everywhere: true }, "clear", "user")!;
    expect(router(every).everywhere![0].branches![0].effects).toEqual([{ clear: "console:router" }, { mode: "user" }]);
    expect(setScopeTarget(s, "router", "iface", "ip/address")).toBeNull();
    expect(scopesSubtitle(scopeLines(s, router(s), "interface"))).toBe("1 режим");
    expect(scopesSubtitle(scopeLines(s, router(s), "clear"))).toBe("во всех режимах");
    expect(scopesSubtitle([])).toBe("нигде");
  });

  it("«Добавить область действия»: the modes, the held one disabled, «Во всех режимах» asks when scopes react", () => {
    const s = withConsole();
    const items = scopeModeItems(s, "router", "interface").filter((x): x is MenuEntry => x.kind === "item");
    expect(items.map((x) => [x.label, x.meta ?? "", Boolean(x.disabled)])).toEqual([
      ["Пользователь", "router>", false],
      ["Привилегированный", "router#", false],
      ["Настройка", "уже есть", true],
      ["Интерфейс", "router(config-if)#", false],
      ["Во всех режимах", "", false],
    ]);
    const cur: Selection = { kind: "consoleCommand", console: "router", command: "interface" };
    const add = consoleAction(s, "consoleAddScope", "iface", cur)!;
    expect(add.kind).toBe("apply");
    const t = add.kind === "apply" ? add.run(s)! : s;
    expect(mode(t, "iface").commands!.map((x) => x.command)).toEqual(["ip/address", "interface"]);
    const all = consoleAction(s, "consoleAddScope", "*", cur)!;
    expect(all.kind).toBe("ask");
    const u = all.kind === "ask" ? all.run(s)! : s;
    expect(mode(u, "config").commands).toBeUndefined();
    expect(router(u).everywhere!.map((x) => x.command)).toEqual(["clear", "interface"]);
    // `ls` acts nowhere: «Во всех режимах» asks nothing.
    expect(consoleAction(s, "consoleAddScope", "*", { kind: "consoleCommand", console: "router", command: "ls" })!.kind).toBe("apply");
  });
});

describe("К2, task 7: the view «Словарь»", () => {
  it("the table, the warning of a command that acts nowhere, a click and the cross", () => {
    const s = withConsole();
    const onOpen = vi.fn();
    const onDelete = vi.fn();
    render(<DictView scenario={s} console={router(s)} selected="interface" onOpen={onOpen} onDelete={onDelete} />);
    expect(screen.getByText("команд 7 · режимов 4")).toBeTruthy();
    expect(screen.getAllByText(NOWHERE)).toHaveLength(2);
    expect(screen.getByText("interface <имя>").closest("tr")!.classList.contains("is-selected")).toBe(true);
    fireEvent.click(screen.getByText("configure terminal"));
    expect(onOpen).toHaveBeenCalledWith("configure/terminal");
    fireEvent.click(screen.getByRole("button", { name: "Удалить команду enable" }));
    expect(onDelete).toHaveBeenCalledWith("enable");
    expect(onOpen).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText("Найти команду"), { target: { value: "ip" } });
    expect(screen.queryByText("enable")).toBeNull();
    expect(screen.getByText("ip address <address> <mask>")).toBeTruthy();
  });

  it("Ctrl+F goes into the search", () => {
    const s = withConsole();
    render(<DictView scenario={s} console={router(s)} onOpen={vi.fn()} onDelete={vi.fn()} />);
    fireEvent.keyDown(window, { key: "f", code: "KeyF", ctrlKey: true });
    expect(document.activeElement).toBe(screen.getByLabelText("Найти команду"));
  });
});

/** A command panel over a document that changes. */
function LiveCommand(p: { s: Scenario; path: string; log: string[]; onDoc?: (s: Scenario) => void; onSelect?: (s: Selection) => void; onAddScope?: () => void }) {
  const [doc, setDoc] = useState(p.s);
  const apply = (label: string, run: (d: Scenario) => Scenario | null) => {
    setDoc((d) => {
      const n = run(d);
      if (!n) return d;
      p.log.push(label);
      p.onDoc?.(n);
      return n;
    });
  };
  return (
    <CommandPanel
      scenario={doc}
      console={router(doc)}
      path={p.path}
      apply={apply}
      onSelect={p.onSelect ?? (() => {})}
      onAddSub={() => {}}
      onAddScope={p.onAddScope}
    />
  );
}

describe("К2, task 7: «Где действует» in the properties of a command", () => {
  it("a scope: the mode, what it does, «Открыть на графе», «Убрать»", () => {
    const log: string[] = [];
    let doc = withConsole();
    const onSelect = vi.fn();
    const onAddScope = vi.fn();
    render(<LiveCommand s={doc} path="interface" log={log} onDoc={(d) => { doc = d; }} onSelect={onSelect} onAddScope={onAddScope} />);
    const row = screen.getByRole("group", { name: "Область действия «Настройка»" });
    expect(within(within(row).getByLabelText("Режим")).getByRole("button").textContent).toContain("Настройка");
    expect(within(within(row).getByLabelText("Что делает")).getByRole("button").textContent).toContain("→ Интерфейс");
    fireEvent.click(within(row).getByRole("button", { name: "Открыть на графе" }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "consoleScope", console: "router", command: "interface", mode: "config", to: "iface" });
    fireEvent.click(within(within(row).getByLabelText("Что делает")).getByRole("button"));
    fireEvent.click(screen.getByRole("option", { name: "На месте" }));
    expect(modeTargets(router(doc), mode(doc, "config").commands![0])).toEqual([]);
    fireEvent.click(within(within(screen.getByRole("group", { name: "Область действия «Настройка»" })).getByLabelText("Режим")).getByRole("button"));
    fireEvent.click(screen.getByRole("option", { name: "Привилегированный" }));
    expect(mode(doc, "priv").commands!.map((x) => x.command)).toEqual(["configure/terminal", "interface"]);
    fireEvent.click(within(screen.getByRole("group", { name: "Область действия «Привилегированный»" })).getByRole("button", { name: "Убрать область действия" }));
    expect(mode(doc, "priv").commands!.map((x) => x.command)).toEqual(["configure/terminal"]);
    expect(log).toEqual(["Изменить действие команды", "Изменить область действия", "Убрать область действия"]);
    expect(screen.getByText("нигде")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Добавить область действия" }));
    expect(onAddScope).toHaveBeenCalledTimes(1);
  });
});
