/**
 * @module features/sim-editor/__tests__/console-route
 * @description Stage К2, task 10 (PLAN_sim_console_k2.md; card 17.14): a route over the graph of a console. A click on
 * an arrow or a command on the spot puts the next milestone `{ console, command, mode }` joined to the one before, a
 * second click takes it away and joins its neighbours; the graph numbers the milestones and fades the rest; the panel
 * lists them in order, the goal checks that read the system and the rating.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { withConsole } from "../../../../../tests/helpers/sim-console";
import { consoleOf } from "../document/consoles";
import { addRoute } from "../document/routes";
import { ConsoleGraph } from "../console/graph-view";
import { ConsoleRoutePanel } from "../console/route-panel";
import { MS_WHEN_HINT, routeCaption, routeNumbers, routeRows, setMilestoneWhen, systemChecks, toggleConsoleMilestone } from "../console/route-model";
import { ConsoleMilestonePanel } from "../console/milestone-panel";

/** The fixture with an empty route and a goal check on the IP address. */
function fixture(): { s: Scenario; dev: string; route: string } {
  const base = withConsole((x) => {
    x.goal = { ...(x.goal ?? { checks: [] }), checks: [...(x.goal?.checks ?? []), { title: "Адрес eth0", when: { field: "ip0", is: "10.0.0.1" } }] };
  });
  const dev = base.variants[0].id;
  const r = addRoute(base, dev)!;
  return { s: r.scenario, dev, route: r.id };
}
const routeOf = (s: Scenario, dev: string, id: string) => s.variants.find((v) => v.id === dev)!.routes!.find((r) => r.id === id)!;

/** Clicks in the order of the card: enable, configure terminal, interface, ip address. */
function walk(): { s: Scenario; dev: string; route: string } {
  const f = fixture();
  let s = f.s;
  for (const [mode, command] of [["user", "enable"], ["priv", "configure/terminal"], ["config", "interface"], ["iface", "ip/address"]] as const) {
    s = toggleConsoleMilestone(s, f.dev, f.route, "router", mode, command)!.scenario;
  }
  return { ...f, s };
}

describe("К2, task 10: milestones on the graph of a console", () => {
  it("a click puts the next milestone, without a scene, joined to the one before", () => {
    const { s, dev, route } = walk();
    const r = routeOf(s, dev, route);
    expect(r.milestones.map((m) => m.on)).toEqual([
      { console: "router", command: "enable", mode: "user" },
      { console: "router", command: "configure/terminal", mode: "priv" },
      { console: "router", command: "interface", mode: "config" },
      { console: "router", command: "ip/address", mode: "iface" },
    ]);
    expect(r.milestones.every((m) => m.scene === undefined)).toBe(true);
    const ids = r.milestones.map((m) => m.id);
    expect(r.links).toEqual([{ from: ids[0], to: ids[1] }, { from: ids[1], to: ids[2] }, { from: ids[2], to: ids[3] }]);
    expect([...routeNumbers(r, "router")]).toEqual([["user|enable", 1], ["priv|configure/terminal", 2], ["config|interface", 3], ["iface|ip/address", 4]]);
  });

  it("a second click takes the milestone away and joins its neighbours; «Во всех режимах» has no mode", () => {
    const w = walk();
    const out = toggleConsoleMilestone(w.s, w.dev, w.route, "router", "priv", "configure/terminal")!;
    expect(out.added).toBe(false);
    const r = routeOf(out.scenario, w.dev, w.route);
    const ids = r.milestones.map((m) => m.id);
    expect(ids).toHaveLength(3);
    expect(r.links).toEqual([{ from: ids[1], to: ids[2] }, { from: ids[0], to: ids[1] }]);
    const all = toggleConsoleMilestone(out.scenario, w.dev, w.route, "router", undefined, "clear")!;
    expect(routeOf(all.scenario, w.dev, w.route).milestones.at(-1)?.on).toEqual({ console: "router", command: "clear" });
  });

  it("the rows say where a milestone stands; the goal reads the attributes", () => {
    const { s, dev, route } = walk();
    const rows = routeRows(s, consoleOf(s, "router")!, routeOf(s, dev, route));
    expect(rows.map((r) => `${r.n} ${r.text} | ${r.where}`)).toEqual([
      "1 enable | Пользователь → Привилегированный",
      "2 configure terminal | Привилегированный → Настройка",
      "3 interface | Настройка → Интерфейс",
      "4 ip address | в «Интерфейс»",
    ]);
    expect(systemChecks(s).map((c) => c.title)).toContain("Адрес eth0");
    expect(routeCaption("Через консоль", 4)).toBe("Слой маршрута «Через консоль» · вехи 1–4 по порядку · остальное приглушено");
  });
});

describe("К2, task 10: a milestone without a mode", () => {
  it("stands on the arrow of its command in any mode, says where, and a click on that arrow takes it away", () => {
    const f = fixture();
    const s = structuredClone(f.s);
    const r = s.variants[0].routes!.find((x) => x.id === f.route)!;
    r.milestones = [{ id: "m1", on: { console: "router", command: "interface" } }];
    expect(routeRows(s, consoleOf(s, "router")!, r).map((x) => x.where)).toEqual(["Настройка → Интерфейс"]);
    const onToggle = vi.fn();
    render(
      <ConsoleGraph
        scenario={s} console={consoleOf(s, "router")!} selection={null} onSelect={vi.fn()} onMove={vi.fn()} onAddMode={vi.fn()} onLink={vi.fn()}
        route={{ title: r.title, numbers: routeNumbers(r, "router"), onToggle }}
      />,
    );
    expect(screen.getByTitle(`Веха 1 маршрута «${r.title}»`)).toBeTruthy();
    const out = toggleConsoleMilestone(s, f.dev, f.route, "router", "config", "interface")!;
    expect(out.added).toBe(false);
    expect(routeOf(out.scenario, f.dev, f.route).milestones).toEqual([]);
  });
});

describe("К2, task 10: the route layer and its panel", () => {
  it("the graph numbers the milestones, fades the rest, and a click toggles instead of selecting", () => {
    const { s, dev, route } = walk();
    const r = routeOf(s, dev, route);
    const onToggle = vi.fn();
    const onSelect = vi.fn();
    render(
      <ConsoleGraph
        scenario={s}
        console={consoleOf(s, "router")!}
        selection={null}
        onSelect={onSelect}
        onMove={vi.fn()}
        onAddMode={vi.fn()}
        onLink={vi.fn()}
        route={{ title: r.title, numbers: routeNumbers(r, "router"), onToggle }}
      />,
    );
    const graph = screen.getByRole("region", { name: "Граф сессии: Консоль маршрутизатора" });
    expect(within(graph).getByTitle(`Веха 4 маршрута «${r.title}»`)).toBeTruthy();
    expect(within(graph).getByText("clear").closest(".tb-simed-cgraph__cmd")?.classList.contains("is-faded")).toBe(true);
    fireEvent.click(within(graph).getByText("clear"));
    expect(onToggle).toHaveBeenLastCalledWith(undefined, "clear");
    fireEvent.click(within(graph).getByRole("button", { name: "Переход interface: Настройка → Интерфейс" }));
    expect(onToggle).toHaveBeenLastCalledWith("config", "interface");
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByText(routeCaption(r.title, 4))).toBeTruthy();
    expect(screen.getByLabelText("Легенда").textContent).toContain("веха маршрута по порядку");
  });

  it("the panel lists the milestones, removes one, opens a goal check and keeps the rating", () => {
    const { s, dev, route } = walk();
    const onToggle = vi.fn();
    const onSelect = vi.fn();
    const apply = vi.fn();
    render(<ConsoleRoutePanel scenario={s} console={consoleOf(s, "router")!} device={dev} route={routeOf(s, dev, route)} apply={apply} onToggle={onToggle} onSelect={onSelect} onOpen={vi.fn()} />);
    expect(within(screen.getByLabelText("Вехи по порядку")).getAllByText(/^(enable|configure terminal|interface|ip address)$/)).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "Убрать веху 4" }));
    expect(onToggle).toHaveBeenLastCalledWith("iface", "ip/address");
    fireEvent.click(screen.getByText("Адрес eth0"));
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "goalCheck" }));
    const rating = screen.getByLabelText("Оценка маршрута") as HTMLInputElement;
    fireEvent.change(rating, { target: { value: "0,5" } });
    fireEvent.blur(rating);
    expect(apply).toHaveBeenCalledWith("Изменить оценку маршрута", expect.any(Function));
  });
});

describe("К2, task 13.3: the condition of a milestone on a console (card 17.23)", () => {
  it("the condition is written into `when` and taken away with the last condition", () => {
    const { s, dev, route } = walk();
    const ms = routeOf(s, dev, route).milestones[2];
    const a = setMilestoneWhen(s, dev, route, ms.id, [{ arg: "name", check: { answerKind: "text", join: "any", rules: [{ kind: "text", match: "regex", value: "^eth0$" }] } }], "all")!;
    expect(routeOf(a, dev, route).milestones[2].when).toEqual({ arg: "name", check: { answerKind: "text", join: "any", rules: [{ kind: "text", match: "regex", value: "^eth0$" }] } });
    expect(routeRows(a, consoleOf(a, "router")!, routeOf(a, dev, route)).map((r) => r.conditional)).toEqual([false, false, true, false]);
    const b = setMilestoneWhen(a, dev, route, ms.id, [], "all")!;
    expect("when" in routeOf(b, dev, route).milestones[2]).toBe(false);
    expect(setMilestoneWhen(a, dev, route, "nope", [], "all")).toBeNull();
  });

  it("a click on a milestone of the list opens it; its «×» only removes it", () => {
    const { s, dev, route } = walk();
    const onOpen = vi.fn();
    const onToggle = vi.fn();
    render(<ConsoleRoutePanel scenario={s} console={consoleOf(s, "router")!} device={dev} route={routeOf(s, dev, route)} apply={vi.fn()} onToggle={onToggle} onSelect={vi.fn()} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole("button", { name: "Веха 3: interface" }));
    expect(onOpen).toHaveBeenLastCalledWith(routeOf(s, dev, route).milestones[2].id);
    fireEvent.click(screen.getByRole("button", { name: "Убрать веху 3" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenLastCalledWith("config", "interface");
  });

  it("the panel of the milestone: «Где», «Засчитана, если» with the console kinds, «Убрать веху», Esc back", () => {
    const { s, dev, route } = walk();
    const r = routeOf(s, dev, route);
    const ms = r.milestones[2];
    const apply = vi.fn();
    const onBack = vi.fn();
    const onToggle = vi.fn();
    const onSelect = vi.fn();
    render(<ConsoleMilestonePanel scenario={s} console={consoleOf(s, "router")!} device={dev} route={r} milestone={ms.id} apply={apply} onBack={onBack} onToggle={onToggle} onSelect={onSelect} />);
    expect(screen.getByText(`Маршрут «${r.title}» › Веха 3`)).toBeTruthy();
    expect(screen.getByText("Переход «Настройка → Интерфейс»")).toBeTruthy();
    expect(screen.getByText(MS_WHEN_HINT)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Открыть переход" }));
    expect(onSelect).toHaveBeenLastCalledWith({ kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" });
    // The first kind the command allows: `interface` has no flags, so the value of its argument.
    fireEvent.click(screen.getByRole("button", { name: "Добавить условие" }));
    expect(apply).toHaveBeenLastCalledWith("Добавить условие вехи", expect.any(Function), undefined);
    const run = apply.mock.calls.at(-1)![1] as (d: Scenario) => Scenario;
    expect(routeOf(run(s), dev, route).milestones[2].when).toMatchObject({ arg: "name" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Убрать веху" }));
    expect(onToggle).toHaveBeenLastCalledWith("config", "interface");
  });

  it("a milestone with a condition: «Значение аргумента», its rules, two conditions join «Все» or «Любое»", () => {
    const { s, dev, route } = walk();
    const ms = routeOf(s, dev, route).milestones[2];
    const rule = { answerKind: "text" as const, join: "any" as const, rules: [{ kind: "text" as const, match: "regex" as const, value: "^eth0$" }] };
    const a = setMilestoneWhen(s, dev, route, ms.id, [{ arg: "name", check: rule }, { line: "^int" }], "all")!;
    render(<ConsoleMilestonePanel scenario={a} console={consoleOf(a, "router")!} device={dev} route={routeOf(a, dev, route)} milestone={ms.id} apply={vi.fn()} onBack={vi.fn()} onToggle={vi.fn()} onSelect={vi.fn()} />);
    expect(document.querySelectorAll(".tb-simed-sw__row")).toHaveLength(2);
    expect(screen.getByText("Все условия")).toBeTruthy();
    expect(screen.getByText("Любое условие")).toBeTruthy();
    expect(screen.getByText("Значение — это")).toBeTruthy();
  });

  it("the graph: a click on the number opens the milestone, the open one is drawn selected", () => {
    const { s, dev, route } = walk();
    const r = routeOf(s, dev, route);
    const onOpen = vi.fn();
    const onToggle = vi.fn();
    render(<ConsoleGraph scenario={s} console={consoleOf(s, "router")!} selection={null} onSelect={vi.fn()} onMove={vi.fn()} onAddMode={vi.fn()} onLink={vi.fn()}
      route={{ title: r.title, numbers: routeNumbers(r, "router"), onToggle, onOpen, open: "iface|ip/address" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Веха 3: свойства" }));
    expect(onOpen).toHaveBeenLastCalledWith("config", "interface");
    expect(onToggle).not.toHaveBeenCalled();
    const chip = screen.getByRole("button", { name: "Веха 4: свойства" }).closest(".tb-simed-cgraph__cmd")!;
    expect(chip.classList.contains("is-selected")).toBe(true);
  });
});
