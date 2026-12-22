/**
 * @module features/sim-editor/__tests__/console-attr
 * @description Stage К2, task 8 (PLAN_sim_console_k2.md; card 17.11): a system attribute — a field with no place on a
 * scene. Who writes it (the reactions «Вписать», the answer of a prompt, the captures of the dictionary) and who reads
 * it (conditions, goal checks, the substitutions `{{<id>}}` of prompts and output); its properties; «+» of «Атрибуты
 * системы»; the commands that write it lit on the graph.
 */
import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { exampleConsole, withConsole } from "../../../../../tests/helpers/sim-console";
import { consoleOf } from "../document/consoles";
import type { Selection } from "../document/selection";
import { commandFacts, writerConsole } from "../console/graph-model";
import { attributeUses, readersSubtitle, writersSubtitle } from "../inspector/attribute-uses";
import { AttributePanel } from "../inspector/attribute-panel";
import { buildTree } from "../tree/tree-model";
import { attributeAddMenu } from "../tree/row-menus";
import type { MenuEntry } from "../window/menus";

const rows = (list: { title: string; caption: string }[]) => list.map((x) => `${x.title} | ${x.caption}`);

describe("К2, task 8: who writes an attribute and who reads it", () => {
  it("the fixture: a reaction «Вписать» and a capture write, a condition and the prompts read", () => {
    const s = withConsole();
    const cur = attributeUses(s, "cur-if");
    expect(rows(cur.writers)).toEqual(["ping | захват аргумента", "interface | в «Настройка»"]);
    expect(rows(cur.readers)).toEqual(["ip address | условие в «Интерфейс»"]);
    expect(cur.writers[1].go).toEqual({ kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" });
    expect(writersSubtitle(cur.writers)).toBe("2 команды");
    expect(readersSubtitle(cur.readers)).toBe("условие");
    const host = attributeUses(s, "hostname");
    expect(host.writers).toEqual([]);
    expect(rows(host.readers)).toEqual([
      "Приглашение консоли | Консоль маршрутизатора",
      "Приглашение | режим «Привилегированный»",
      "Приглашение | режим «Настройка»",
      "Приглашение | режим «Интерфейс»",
    ]);
    expect(writersSubtitle(host.writers)).toBe("никто");
  });

  it("the example: output and the goal read, the subtitle joins the kinds", () => {
    const s = exampleConsole();
    const ip = s.fields!.find((f) => f.title === "eth0: IP-адрес")!;
    const u = attributeUses(s, ip.id);
    expect(u.writers.length).toBeGreaterThan(0);
    expect(u.writers.every((x) => x.command)).toBe(true);
    const kinds = new Set(u.readers.map((x) => x.read));
    expect(kinds.has("вывод")).toBe(true);
    expect(kinds.has("цель")).toBe(true);
    expect(readersSubtitle(u.readers)).toMatch(/вывод/);
    expect(u.readers.find((x) => x.read === "вывод")!.title).toBe("show running-config");
  });

  it("the facts of a command: the ids it writes, the captures of its dictionary command included", () => {
    const s = withConsole();
    const c = consoleOf(s, "router")!;
    expect(commandFacts(s, c, { command: "ping", branches: [{ effects: [] }] }).writeIds).toEqual(["cur-if"]);
    expect(commandFacts(s, c, c.modes[2].commands![0]).writeIds).toEqual(["cur-if"]);
    expect(writerConsole(s, "ip0")).toBe("router");
    expect(writerConsole(s, "hostname")).toBeUndefined();
  });

  it("«Атрибуты системы» in the tree: «+» offers the types of a new attribute", () => {
    const s = withConsole();
    const attrs = buildTree(s).children!.find((x) => x.label === "Атрибуты системы")!;
    expect(attrs.add).toBe("attributeMenu");
    expect(attributeAddMenu().filter((x): x is MenuEntry => x.kind === "item").map((x) => [x.label, x.arg])).toEqual([
      ["Текст", "text"], ["Признак", "check"], ["Выбор", "choice"],
    ]);
  });
});

/** The panel over a document that changes. */
function Live(p: { s: Scenario; field: string; log: string[]; onDoc: (s: Scenario) => void; onGo: (sel: Selection) => void; onKind?: (k: string) => void }) {
  const [doc, setDoc] = useState(p.s);
  const f = doc.fields!.find((x) => x.id === p.field)!;
  const apply = (label: string, run: (d: Scenario) => Scenario | null) => setDoc((d) => {
    const n = run(d);
    if (!n) return d;
    p.log.push(label);
    p.onDoc(n);
    return n;
  });
  return <AttributePanel scenario={doc} field={f} apply={apply} onKind={(k) => p.onKind?.(k)} onFieldId={() => null} onRemoveOption={() => {}} onGo={p.onGo} />;
}

describe("К2, task 8: the properties of an attribute", () => {
  it("the type, the value at the start, «Кто пишет» and «Кто читает» open their places", () => {
    const log: string[] = [];
    let doc = withConsole();
    const onGo = vi.fn();
    const onKind = vi.fn();
    render(<Live s={doc} field="cur-if" log={log} onDoc={(d) => { doc = d; }} onGo={onGo} onKind={onKind} />);
    expect(screen.getByText("По идентификатору атрибут подставляется в текст: {{cur-if}}")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Признак" }));
    expect(onKind).toHaveBeenCalledWith("check");
    const initial = screen.getByLabelText("Значение в начале прогона");
    fireEvent.change(initial, { target: { value: "eth1" } });
    fireEvent.blur(initial);
    expect(doc.fields!.find((f) => f.id === "cur-if")!.initial).toBe("eth1");
    expect(screen.getByText("2 команды")).toBeTruthy();
    fireEvent.click(screen.getByText("interface"));
    expect(onGo).toHaveBeenCalledWith({ kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" });
    fireEvent.click(screen.getByText("ip address"));
    expect(onGo).toHaveBeenLastCalledWith({ kind: "consoleScope", console: "router", mode: "iface", command: "ip/address" });
    expect(log).toEqual(["Изменить начальное значение"]);
    // Nothing a participant types into: no mask, no hint.
    expect(screen.queryByText("Маска ввода")).toBeNull();
    expect(screen.queryByText("Подсказка к полю")).toBeNull();
  });
});
