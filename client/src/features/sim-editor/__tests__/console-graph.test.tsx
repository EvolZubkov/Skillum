/**
 * @module features/sim-editor/__tests__/console-graph
 * @description Stage К2, task 5 (PLAN_sim_console_k2.md): the session graph of a console (card 17.6) — the cards of
 * the modes with their commands on the spot, the arrows of the commands that move the session, the layout and the
 * lines, Delete on an arrow, the properties of a mode, the commands of the graph in the inspector and on the toolbar.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { withConsole } from "../../../../../tests/helpers/sim-console";
import { consoleOf, modeTargets, removeTransition } from "../document/consoles";
import { selectionExists } from "../document/editor-state";
import type { Selection } from "../document/selection";
import { consoleAction, IN_MODE, modeCommandItems, targetModeItems } from "../console/console-actions";
import {
  autoLayout, cardPlaces, edgeGeom, edgeLanes, EVERYWHERE, graphCards, graphEdges, MARGIN, modeLines, NODE_W,
} from "../console/graph-model";
import { ConsoleGraph, GRAPH_HINT } from "../console/graph-view";
import { ModePanel, promptHint } from "../console/mode-panel";
import { ScopePanel } from "../console/scope-panel";
import { inspectorHead } from "../inspector/inspector";
import { Toolbar, type ToolbarProps } from "../window/toolbar";

const router = (s: Scenario) => consoleOf(s, "router")!;

describe("К2, task 5: what the graph shows", () => {
  it("cards: the modes with their prompts and commands on the spot, then «Во всех режимах»", () => {
    const s = withConsole();
    const cards = graphCards(s, router(s));
    expect(cards.map((c) => [c.id, c.title, c.prompt, c.start])).toEqual([
      ["user", "Пользователь", "router>", true],
      ["priv", "Привилегированный", "router#", false],
      ["config", "Настройка", "router(config)#", false],
      ["iface", "Интерфейс", "router(config-if)#", false],
      [EVERYWHERE, "Во всех режимах", undefined, false],
    ]);
    // `interface` moves the session: an arrow, not a command on the spot.
    expect(cards.find((c) => c.id === "config")!.here).toEqual([]);
    expect(cards.find((c) => c.id === "iface")!.here).toEqual([
      { command: "ip/address", text: "ip address", facts: { writes: ["eth0: IP-адрес"], writeIds: ["ip0"], prints: false, clears: false, asks: false } },
    ]);
    expect(cards.find((c) => c.id === EVERYWHERE)!.here[0]).toMatchObject({ text: "clear", facts: { clears: true } });
  });

  it("arrows: a reaction `mode` anywhere, prompts included; one arrow per pair, its commands joined", () => {
    const s = withConsole((x) => {
      // `exit` and `end` both lead from «Настройка» to «Привилегированный».
      x.consoles![0].commands!.push({ id: "exit", name: "exit" }, { id: "end", name: "end" });
      x.consoles![0].modes[2].commands!.push(
        { command: "exit", branches: [{ effects: [{ mode: "priv" }] }] },
        { command: "end", otherwise: [{ print: "bye" }, { mode: "priv" }] },
      );
    });
    const edges = graphEdges(s, router(s));
    expect(edges.map((e) => [e.key, e.commands.map((c) => c.text)])).toEqual([
      ["user>priv", ["enable"]],
      ["priv>config", ["configure terminal"]],
      ["config>iface", ["interface"]],
      ["config>priv", ["exit", "end"]],
    ]);
    expect(edges[0].commands[0].facts).toMatchObject({ asks: true, prints: true });
    expect(edges[2].commands[0].facts.writes).toEqual(["Текущий интерфейс"]);
    expect(modeTargets(router(s), router(s).modes[0].commands![0])).toEqual(["priv"]);
  });

  it("the rows of a mode: commands on the spot with what they write, arrows out and in", () => {
    const s = withConsole();
    const c = router(s);
    expect(modeLines(s, c, "config")).toEqual({
      here: [],
      out: [{ command: "interface", text: "interface", mode: "iface", meta: "в «Интерфейс»" }],
      into: [{ command: "configure/terminal", text: "configure terminal", mode: "priv", meta: "из «Привилегированный»" }],
    });
    expect(modeLines(s, c, "iface").here).toEqual([{ command: "ip/address", text: "ip address", meta: "пишет: eth0: IP-адрес" }]);
  });

  it("the layout: columns by the distance from the start; unplaced cards go under the placed ones; «Во всех режимах» on the right", () => {
    const s = withConsole();
    const c = router(s);
    const auto = autoLayout(c);
    // Four columns wrap into two bands, the second right to left: a snake.
    expect([...auto.entries()].map(([id, p]) => [id, p.x, p.y])).toEqual([
      ["user", MARGIN, MARGIN], ["priv", 440, MARGIN], ["config", 440, 270], ["iface", MARGIN, 270],
    ]);
    const places = cardPlaces(c);
    expect(places.get("user")).toEqual({ x: 40, y: 40 });
    expect(places.get("priv")).toEqual({ x: 440, y: 270 });
    expect(places.get(EVERYWHERE)).toEqual({ x: 440 + NODE_W + 140, y: 40 });
    // A mode nothing reaches stands in the column after the last.
    const lone = { ...c, modes: [...c.modes, { id: "lone", title: "Один" }] };
    expect(autoLayout(lone).get("lone")).toEqual({ x: MARGIN, y: MARGIN + 2 * 230 });
  });

  it("lines at right angles: down, across, around a corner, a loop; two arrows of a pair side by side", () => {
    const a = { x: 0, y: 0, w: 200, h: 100 };
    expect(edgeGeom(a, { x: 50, y: 300, w: 200, h: 100 }).d).toBe("M125,100 L125,300");
    expect(edgeGeom(a, { x: 400, y: 20, w: 200, h: 100 }).d).toBe("M200,60 L400,60");
    expect(edgeGeom(a, { x: 400, y: 300, w: 200, h: 100 })).toEqual({ d: "M100,100 L100,350 L400,350", label: { x: 250, y: 350 } });
    expect(edgeGeom(a, a, 0, true).d).toBe("M200,24 L240,24 L240,64 L200,64");
    const c = { x: 0, y: 300, w: 200, h: 100 };
    // A card in the corner of the bend: the line goes round the other corner.
    const b = { x: 400, y: 300, w: 200, h: 100 };
    expect(edgeGeom(a, b, 0, false, [{ x: 0, y: 300, w: 200, h: 100 }]).d).toBe("M200,50 L500,50 L500,300");
    // Both corners are taken: through the gap between the rows.
    expect(edgeGeom(a, b, 0, false, [{ x: 0, y: 300, w: 200, h: 100 }, { x: 400, y: 0, w: 200, h: 100 }]).d)
      .toBe("M100,100 L100,200 L500,200 L500,300");
    // A card between two cards of one column: the line goes round it on the right.
    expect(edgeGeom(a, { x: 0, y: 600, w: 200, h: 100 }, 0, false, [c]).d).toBe("M200,50 L230,50 L230,650 L200,650");
    // The two labels of a pair running up and down stand apart.
    expect(edgeGeom(a, c, -18).label.y).not.toBe(edgeGeom(c, a, 18).label.y);
    const lanes = edgeLanes([
      { key: "a>b", from: "a", to: "b", commands: [] }, { key: "b>a", from: "b", to: "a", commands: [] }, { key: "b>c", from: "b", to: "c", commands: [] },
    ]);
    expect([...lanes.values()]).toEqual([-18, 18, 0]);
  });
});

describe("К2, task 5: Delete on an arrow and the commands of a mode", () => {
  it("an arrow goes: its branches, the reaction `mode` in «иначе» and in prompts; an empty command leaves the mode", () => {
    const s = withConsole();
    const a = removeTransition(s, "router", "config", "interface", "iface")!;
    // The branch into «Интерфейс» went, «иначе» stays.
    expect(router(a).modes[2].commands).toEqual([{ command: "interface", otherwise: [{ print: "% Invalid interface {{arg.name}}", stream: "err" }] }]);
    const b = removeTransition(s, "router", "priv", "configure/terminal", "config")!;
    expect(router(b).modes[1].commands).toBeUndefined();
    const c = removeTransition(s, "router", "user", "enable", "priv")!;
    const ask = (router(c).modes[0].commands![0].branches![0].effects[0] as { ask: { branches: { effects: unknown[] }[] } }).ask;
    expect(ask.branches[0].effects).toEqual([]);
    expect(removeTransition(s, "router", "user", "enable", "config")).toBeNull();
  });

  it("the selection of an arrow or a command on the spot lives while the document holds it", () => {
    const s = withConsole();
    expect(selectionExists(s, { kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" })).toBe(true);
    expect(selectionExists(s, { kind: "consoleScope", console: "router", mode: "config", command: "interface" })).toBe(false);
    expect(selectionExists(s, { kind: "consoleScope", console: "router", mode: "iface", command: "ip/address" })).toBe(true);
    expect(selectionExists(s, { kind: "consoleScope", console: "router", command: "clear" })).toBe(true);
    const gone = removeTransition(s, "router", "config", "interface", "iface")!;
    expect(selectionExists(gone, { kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" })).toBe(false);
  });

  it("Delete: an arrow, a command on the spot, a command of every mode; «Добавить команду на месте»", () => {
    const s = withConsole();
    const arrow = consoleAction(s, "delete", undefined, { kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" })!;
    expect(arrow).toMatchObject({ kind: "apply", label: "Удалить переход", select: { kind: "console", console: "router", mode: "config" } });
    const here = consoleAction(s, "delete", undefined, { kind: "consoleScope", console: "router", mode: "iface", command: "ip/address" })!;
    expect(here.kind === "apply" && router(here.run(s)!).modes[3].commands).toBeUndefined();
    const every = consoleAction(s, "delete", undefined, { kind: "consoleScope", console: "router", command: "clear" })!;
    expect(every.kind === "apply" && router(every.run(s)!).everywhere).toBeUndefined();
    const add = consoleAction(s, "consoleAddHere", "ls", { kind: "console", console: "router", mode: "iface" })!;
    expect(add).toMatchObject({ label: "Добавить команду на месте", select: { kind: "consoleScope", console: "router", mode: "iface", command: "ls" } });
    expect(add.kind === "apply" && router(add.run(s)!).modes[3].commands!.map((x) => x.command)).toEqual(["ip/address", "ls"]);
    expect(consoleAction(s, "consoleAddHere", "ls", { kind: "console", console: "router" })).toBeNull();
  });

  it("the choices of a mode: dictionary commands, the held ones off for a command on the spot; the other modes", () => {
    const s = withConsole();
    const items = modeCommandItems(s, "router", "iface", "consoleAddHere");
    expect(items.map((i) => i.label)).toEqual(["enable", "configure", "configure terminal", "interface", "ip", "ip address", "ls", "ping", "clear"]);
    expect(items.find((i) => i.arg === "ip/address")!.disabled).toBe(IN_MODE);
    expect(items.find((i) => i.arg === "ping")!.icon).toBe("regex");
    expect(modeCommandItems(s, "router", "iface", "consoleOutCmd", false).every((i) => !i.disabled)).toBe(true);
    expect(targetModeItems(s, "router", "iface").map((i) => [i.label, i.arg, i.icon])).toEqual([
      ["Пользователь", "user", "circle-play"], ["Привилегированный", "priv", "circle-dot"], ["Настройка", "config", "circle-dot"],
    ]);
  });
});

describe("К2, task 5: the panels", () => {
  it("the head: an arrow and a command on the spot name their console and mode", () => {
    const s = withConsole();
    expect(inspectorHead(s, { kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" }))
      .toEqual({ parent: "Консоль маршрутизатора › Переход", title: "interface", mono: true, icon: "arrow-right" });
    expect(inspectorHead(s, { kind: "consoleScope", console: "router", command: "clear" }))
      .toEqual({ parent: "Консоль маршрутизатора › Во всех режимах › Команда на месте", title: "clear", mono: true, icon: "corner-down-left" });
  });

  it("the panel of a mode: rows open the graph commands, the start mode, the trap of the mode", () => {
    const s = withConsole();
    const c = router(s);
    const out = { scenario: s, labels: [] as string[], selected: [] as Selection[], here: 0, outs: 0 };
    const apply = (label: string, run: (d: Scenario) => Scenario | null) => { out.labels.push(label); const r = run(out.scenario); if (r) out.scenario = r; };
    render(
      <ModePanel
        scenario={s}
        console={c}
        mode={c.modes[2]}
        apply={apply}
        onSelect={(x) => out.selected.push(x)}
        onAddHere={() => { out.here += 1; }}
        onAddOut={() => { out.outs += 1; }}
      />,
    );
    fireEvent.click(screen.getByText("в «Интерфейс»"));
    expect(out.selected.at(-1)).toEqual({ kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" });
    fireEvent.click(screen.getByText("из «Привилегированный»"));
    expect(out.selected.at(-1)).toEqual({ kind: "consoleScope", console: "router", mode: "priv", command: "configure/terminal", to: "config" });
    fireEvent.click(screen.getByRole("button", { name: "Добавить команду на месте" }));
    fireEvent.click(screen.getByRole("button", { name: "Добавить переход" }));
    expect([out.here, out.outs]).toEqual([1, 1]);
    fireEvent.click(screen.getByRole("checkbox", { name: /^Начальный режим/ }));
    expect(router(out.scenario).modes.find((m) => m.start)!.id).toBe("config");
    fireEvent.click(screen.getByRole("button", { name: "Своё" }));
    expect(router(out.scenario).modes[2].unavailable).toEqual({ effects: [] });
    expect(out.labels).toEqual(["Сделать режим начальным", "Своя реакция на неопределённую команду"]);
  });

  it("the trap of the mode lists its own reactions; the start mode cannot be unset; the prompt hint names the attribute", () => {
    const s = withConsole();
    const c = router(s);
    render(<ModePanel scenario={s} console={c} mode={c.modes[3]} apply={vi.fn()} onSelect={vi.fn()} onAddHere={vi.fn()} onAddOut={vi.fn()} />);
    expect(screen.getByText("вывести, ошибки: % Not in interface mode")).toBeTruthy();
    expect(promptHint(s, "{{hostname}}#")).toBe("Консоль показывает его, пока сессия в этом режиме. {{атрибут}} подставляет значение: router — из «Имя устройства»");
  });

  it("the panel of a graph command opens its dictionary command", () => {
    const s = withConsole();
    const onSelect = vi.fn();
    render(<ScopePanel scenario={s} console={router(s)} sel={{ kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" }} apply={vi.fn()} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("button", { name: "Открыть команду в словаре" }));
    expect(onSelect).toHaveBeenLastCalledWith({ kind: "consoleCommand", console: "router", command: "interface" });
  });
});

describe("К2, task 5: the graph and its tools", () => {
  /** Renders the graph with spies. */
  function mount(selection: Selection | null = null) {
    const s = withConsole();
    const p = { onSelect: vi.fn(), onMove: vi.fn(), onAddMode: vi.fn(), onLink: vi.fn() };
    render(<ConsoleGraph scenario={s} console={router(s)} selection={selection} {...p} />);
    return p;
  }

  it("draws the cards, the commands on the spot and the labels of the arrows; clicks select them", () => {
    const p = mount();
    const graph = screen.getByRole("region", { name: "Граф сессии: Консоль маршрутизатора" });
    expect(within(graph).getByRole("button", { name: "Режим «Интерфейс»" })).toBeTruthy();
    expect(within(graph).getByRole("group", { name: "Во всех режимах" })).toBeTruthy();
    fireEvent.click(within(graph).getByRole("button", { name: "Переход interface: Настройка → Интерфейс" }));
    expect(p.onSelect).toHaveBeenLastCalledWith({ kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" });
    fireEvent.click(within(graph).getByText("ip address"));
    expect(p.onSelect).toHaveBeenLastCalledWith({ kind: "consoleScope", console: "router", mode: "iface", command: "ip/address" });
    fireEvent.click(within(graph).getByText("clear"));
    expect(p.onSelect).toHaveBeenLastCalledWith({ kind: "consoleScope", console: "router", command: "clear" });
    expect(screen.getByText(GRAPH_HINT)).toBeTruthy();
    expect(screen.getByLabelText("Спрашивает пароль")).toBeTruthy();
  });

  it("a click on a card selects the mode, a drag moves it, a double click on the empty graph adds a mode", () => {
    const p = mount();
    const card = screen.getByRole("button", { name: "Режим «Настройка»" });
    fireEvent.pointerDown(card, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(card, { clientX: 10, clientY: 10 });
    expect(p.onSelect).toHaveBeenLastCalledWith({ kind: "console", console: "router", mode: "config" });
    fireEvent.pointerDown(card, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(card, { clientX: 30, clientY: 10 });
    fireEvent.pointerUp(card, { clientX: 30, clientY: 10 });
    expect(p.onMove).toHaveBeenCalledTimes(1);
    const [mode, at] = p.onMove.mock.calls[0];
    expect(mode).toBe("config");
    expect(at.x).toBeGreaterThan(440);
    fireEvent.doubleClick(screen.getByRole("region", { name: /Граф сессии/ }), { clientX: 400, clientY: 400 });
    expect(p.onAddMode).toHaveBeenCalledTimes(1);
  });

  it("the selected mode shows the point of a new arrow; the selected arrow is marked", () => {
    mount({ kind: "console", console: "router", mode: "config" });
    expect(screen.getByLabelText("Новый переход")).toBeTruthy();
    expect(screen.getByText("Выделен режим «Настройка». " + GRAPH_HINT)).toBeTruthy();
  });

  it("the toolbar: «Добавить режим», «Упорядочить автоматически», «Словарь» switches the view, «Маршрут» opens the list of the routes", () => {
    const tools = { view: "graph" as const, onView: vi.fn(), onAddCommand: vi.fn(), onAddMode: vi.fn(), onArrange: vi.fn(), scale: 0.62, onZoom: vi.fn(), route: null, onRoute: vi.fn() };
    const base: ToolbarProps = {
      save: { icon: "cloud-check", text: "Сохранено", canSave: false, saveHint: "", canPublish: false, publishHint: "" },
      canUndo: false, canRedo: false, undoLabel: null, redoLabel: null, canDelete: false,
      view: "scene", sceneOpen: false, errors: 0, warnings: 0, checksOpen: false,
      devices: [{ id: "mon", title: "Монитор WUXGA", scenes: 4 }], runDevice: "mon", leftPanel: true, rightPanel: true, onCommand: vi.fn(),
    };
    render(<Toolbar {...base} console={tools} fold={0} />);
    fireEvent.click(screen.getByRole("button", { name: "Добавить режим" }));
    fireEvent.click(screen.getByRole("button", { name: "Упорядочить автоматически" }));
    expect([tools.onAddMode.mock.calls.length, tools.onArrange.mock.calls.length]).toEqual([1, 1]);
    fireEvent.click(screen.getByRole("button", { name: "Словарь" }));
    expect(tools.onView).toHaveBeenCalledWith("dict");
    fireEvent.click(screen.getByRole("button", { name: "Маршрут" }));
    expect(tools.onRoute).toHaveBeenCalledTimes(1);
    // The canvas tools give way to the graph.
    expect(screen.queryByRole("button", { name: "Прямоугольная зона (R)" })).toBeNull();
  });
});
