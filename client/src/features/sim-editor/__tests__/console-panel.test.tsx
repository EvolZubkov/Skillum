/**
 * @module features/sim-editor/__tests__/console-panel
 * @description Stage К2, task 3 (PLAN_sim_console_k2.md): the properties of a console — the description and the look
 * over the scenario's look of consoles, the dictionary with the search, the order and the help printed by the player's
 * code, the modes and the scenes the console stands on (cards 17.1, 17.2).
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { DEFAULT_CONSOLE_LOOK } from "@shared/sim/console-view";
import { usageLines } from "@shared/sim/console/parse";
import { withConsole } from "../../../../../tests/helpers/sim-console";
import { consoleOf } from "../document/consoles";
import type { Selection } from "../document/selection";
import {
  baseConsoleLook, commandHelp, dictRows, dropTarget, effectiveConsoleLook, modeRows, modesCaption, placeRows, sectionSubtitles,
  subsTag, withLookValue,
} from "../console/console-model";
import { ConsolePanel } from "../console/console-panel";
import { inspectorHead } from "../inspector/inspector";

const router = (s: Scenario) => consoleOf(s, "router")!;

/** Renders the panel; `apply` runs the change on the scenario and keeps the result. */
function mount(s: Scenario, extra: { commands?: boolean } = {}) {
  const out = { scenario: s, labels: [] as string[], selected: [] as Selection[], added: 0, graph: 0 };
  const apply = (label: string, run: (d: Scenario) => Scenario | null) => {
    const r = run(out.scenario);
    out.labels.push(label);
    if (r) out.scenario = r;
  };
  render(
    <ConsolePanel
      scenario={s}
      console={router(s)}
      apply={apply}
      pipette={{ key: null, toggle: vi.fn() }}
      onSelect={(x) => out.selected.push(x)}
      onAddCommand={() => { out.added += 1; }}
      onOpenGraph={() => { out.graph += 1; }}
      commands={extra.commands}
    />,
  );
  return out;
}

describe("К2, task 3: the model of the properties", () => {
  it("the look falls back to the scenario's look of consoles, then to the player's defaults", () => {
    const s = withConsole((x) => { x.look = { console: { font: "Courier New", accent: "#123456" } }; });
    expect(baseConsoleLook(s)).toEqual({ ...DEFAULT_CONSOLE_LOOK, font: "Courier New", accent: "#123456" });
    const eff = effectiveConsoleLook(s, router(s));
    expect(eff).toMatchObject({ font: "Consolas", size: 14, background: "#101010", accent: "#123456", warn: DEFAULT_CONSOLE_LOOK.warn });
  });

  it("one value of the own look changes; the last one removed takes the look away", () => {
    const c = { id: "c", modes: [], look: { size: 14 } };
    expect(withLookValue(c, "ok", "#00FF00")).toEqual({ size: 14, ok: "#00FF00" });
    expect(withLookValue(c, "size", undefined)).toBeUndefined();
  });

  it("the rows of the dictionary: top level in order, subcommands counted, the search over names, aliases and descriptions", () => {
    const c = router(withConsole());
    expect(dictRows(c).map((r) => r.name)).toEqual(["enable", "configure", "interface", "ip", "ls", "ping", "clear"]);
    expect(dictRows(c).find((r) => r.id === "configure")).toMatchObject({ subs: 1, pattern: false });
    expect(dictRows(c).find((r) => r.id === "ping")).toMatchObject({ pattern: true });
    expect(dictRows(c, "INT").map((r) => r.id)).toEqual(["interface"]);
    expect(dictRows(c, "привилег").map((r) => r.id)).toEqual(["enable"]);
    expect(dictRows(c, "terminal").map((r) => r.id)).toEqual(["configure"]);
    expect(subsTag(2)).toBe("подкоманд 2");
    expect(subsTag(0)).toBeNull();
  });

  it("the help is the player's usage text, a subcommand under its command, in the language of the scenario", () => {
    const s = withConsole();
    const c = router(s);
    expect(commandHelp(s, c, "enable")).toEqual(["Привилегированный режим", "Использование: enable"]);
    expect(commandHelp(s, c, "ls")).toEqual(usageLines([c.commands!.find((x) => x.id === "ls")!]));
    expect(commandHelp(s, c, "ls")[0]).toBe("Использование: ls [-a] [-n <значение>]");
    expect(commandHelp(s, c, "configure/terminal")[0]).toBe("Использование: configure terminal");
    expect(commandHelp(s, c, "nope")).toEqual([]);
    expect(commandHelp(s, c, "configure/nope")).toEqual([]);
    const en = withConsole((x) => { x.meta.language = "en"; });
    expect(commandHelp(en, router(en), "clear")).toEqual(["Usage: clear"]);
  });

  it("the modes show the start one and the prompt with the initial values; the caption names a single mode", () => {
    const s = withConsole();
    expect(modeRows(s, router(s)).slice(0, 2)).toEqual([
      { id: "user", title: "Пользователь", start: true, caption: "начальный · router>" },
      { id: "priv", title: "Привилегированный", start: false, caption: "router#" },
    ]);
    expect(modesCaption(1)).toContain("У этой консоли режим один");
    expect(modesCaption(4)).not.toContain("режим один");
  });

  it("the places, the subtitles and the index of a dropped row", () => {
    const s = withConsole();
    const rows = placeRows(s, "router");
    expect(rows).toHaveLength(1);
    expect(rows[0].caption).toBe("принимает ввод");
    const out = withConsole((x) => { x.variants[0].scenes.find((y) => y.id === x.variants[0].start)!.consoles![0].editable = false; });
    expect(placeRows(out, "router")[0].caption).toBe("только вывод");
    expect(sectionSubtitles(s, router(s))).toEqual({ commands: "7 · свой словарь консоли", modes: "4 · граф сессии", places: "1 сцена" });
    const none = withConsole((x) => { x.variants[0].scenes.forEach((y) => { delete y.consoles; }); });
    expect(sectionSubtitles(none, router(none)).places).toBe("нигде");
    expect(dropTarget(0, 3)).toBe(2);
    expect(dropTarget(4, 1)).toBe(1);
  });

  it("the head of a console row: «Сценарий › Консоли» and its title", () => {
    expect(inspectorHead(withConsole(), { kind: "console", console: "router" })).toEqual({ parent: "Сценарий › Консоли", title: "Консоль маршрутизатора" });
  });
});

describe("К2, task 3: the panel", () => {
  it("«Основное» edits the title, the prompt, the switches and Tab completion", () => {
    const out = mount(withConsole());
    const prompt = screen.getByLabelText("Приглашение") as HTMLInputElement;
    expect(prompt.value).toBe("{{hostname}}>");
    fireEvent.change(prompt, { target: { value: "" } });
    fireEvent.blur(prompt);
    expect(router(out.scenario).prompt).toBe("");
    fireEvent.click(screen.getByRole("checkbox", { name: /^Регистр имён различается/ }));
    expect(router(out.scenario).caseSensitive).toBeUndefined();
    fireEvent.click(screen.getByRole("checkbox", { name: /^Неразобранная строка — сбой/ }));
    expect(router(out.scenario).parseFault).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Выключено" }));
    expect(router(out.scenario).completion).toBeUndefined();
    const title = screen.getByLabelText("Название") as HTMLInputElement;
    fireEvent.change(title, { target: { value: "  " } });
    fireEvent.blur(title);
    expect(screen.getByText("Введите название")).toBeTruthy();
  });

  it("«Вид» shows the own values; «Вернуть как в сценарии» takes one away", () => {
    const out = mount(withConsole());
    expect(screen.getByLabelText("[ok] Успех").textContent).toContain("#3FB950");
    expect(screen.getByLabelText("[warn] Предупреждение").textContent).toContain(DEFAULT_CONSOLE_LOOK.warn);
    expect(screen.getAllByLabelText("Вернуть как в сценарии")).toHaveLength(4);
    fireEvent.click(screen.getAllByLabelText("Вернуть как в сценарии")[0]);
    expect(router(out.scenario).look?.background).toBeUndefined();
    expect(router(out.scenario).look?.size).toBe(14);
  });

  it("«Команды» unfolded: the rows open their command, the help follows the hovered one, «Добавить команду» adds", () => {
    const out = mount(withConsole(), { commands: true });
    expect(screen.getByText("Справка «enable»")).toBeTruthy();
    fireEvent.mouseEnter(screen.getByRole("button", { name: "ls" }));
    expect(screen.getByText("Справка «ls»")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "configure" }));
    expect(out.selected.at(-1)).toEqual({ kind: "consoleCommand", console: "router", command: "configure" });
    fireEvent.change(screen.getByLabelText("Найти команду"), { target: { value: "zzz" } });
    expect(screen.getByText("Ничего не найдено")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Добавить команду" }));
    expect(out.added).toBe(1);
  });

  it("a row dragged before another changes the order of the dictionary", () => {
    const out = mount(withConsole(), { commands: true });
    const grip = (name: string) => screen.getByRole("button", { name }).querySelector(".tb-simed-conrow__grip")!;
    const data = { effectAllowed: "", setData: vi.fn() };
    fireEvent.dragStart(grip("clear"), { dataTransfer: data });
    fireEvent.dragOver(screen.getByRole("button", { name: "enable" }), { dataTransfer: data });
    fireEvent.drop(screen.getByRole("button", { name: "enable" }), { dataTransfer: data });
    expect(out.labels.at(-1)).toBe("Переставить команду");
    expect(router(out.scenario).commands!.map((c) => c.id)[0]).toBe("clear");
  });

  it("«Режимы» and «Где стоит» open the mode and the place; «Открыть граф» opens the graph", () => {
    const s = withConsole();
    const out = mount(s);
    fireEvent.click(screen.getByText("Привилегированный"));
    expect(out.selected.at(-1)).toEqual({ kind: "console", console: "router", mode: "priv" });
    const start = s.variants[0].scenes.find((x) => x.id === s.variants[0].start)!;
    fireEvent.click(screen.getByText(start.title ?? start.id));
    expect(out.selected.at(-1)).toEqual({ kind: "consolePlace", device: s.variants[0].id, scene: start.id, console: "router" });
    fireEvent.click(screen.getByRole("button", { name: "Открыть граф" }));
    expect(out.graph).toBe(1);
  });
});
