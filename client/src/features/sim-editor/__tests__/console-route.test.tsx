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
import { routeCaption, routeNumbers, routeRows, systemChecks, toggleConsoleMilestone } from "../console/route-model";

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
    render(<ConsoleRoutePanel scenario={s} console={consoleOf(s, "router")!} device={dev} route={routeOf(s, dev, route)} apply={apply} onToggle={onToggle} onSelect={onSelect} />);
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
