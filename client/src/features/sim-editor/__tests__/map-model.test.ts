/**
 * @module features/sim-editor/__tests__/map-model
 * @description The model of the map (stage Э8, PLAN_sim_e8_map.md, tasks 1, 2 and 5; cards 10.5, 10.7, 10.14 – 10.17,
 * 10.22, 10.28, 11.6): the actions that lead from one scene to another, the lines of a route derived from its
 * milestones, the commands on milestones and arrows, the layout of the cards, the steps of a recording and the marks of
 * its protocol rows (finding 8 of the Э8 acceptance), a second milestone on entering a scene (discrepancy 2).
 */
import { describe, expect, it } from "vitest";
import type { SimEvent } from "@shared/sim/contract";
import { validateScenario, type ValidationIssue } from "@shared/sim/validate";
import {
  actionsTo, addEntryMilestone, addMilestone, addRouteLink, entryCount, mergeRecorded, milestoneTitle, moveMilestone, removeMilestone, routeIn,
  routeLines, routeWalk, setMilestoneVia, toggleMilestone,
} from "../document/route-edit";
import { addRoute } from "../document/routes";
import { layoutMap } from "../map/map-layout";
import { RECORD_FIX_ERRORS, RECORD_NO_SCENES, recordBlocker, recordTags, recordedSteps, recordingScenario } from "../run/record";
import { archiveFilesOf, exampleFull } from "../../../../../tests/helpers/sim-example";

const MON = "monitor-wuxga";

/**
 * The example with a new empty route.
 *
 * @returns The scenario and the route id.
 */
function withNewRoute() {
  const r = addRoute(exampleFull(), MON)!;
  return { s: r.scenario, route: r.id };
}

describe("actions and lines of the map", () => {
  it("offers the actions of a scene that already lead to the target, and nothing else", () => {
    const s = exampleFull();
    expect(actionsTo(s, MON, "home", "list").map((a) => a.title)).toEqual(["Входящие"]);
    // «+ Создать», «Новый входящий», Ctrl+N and the menu item «Файл › Создать входящий» lead to the card.
    const toForm = actionsTo(s, MON, "list", "form");
    expect(toForm.map((a) => a.kind)).toEqual(["zone", "zone", "key", "menu"]);
    expect(actionsTo(s, MON, "home", "done")).toEqual([]);
  });

  it("derives a line from a milestone on an action that leads to another scene, not from a field", () => {
    const s = exampleFull();
    const route = routeIn(s, MON, "toolbar")!;
    const lines = routeLines(s, MON, route);
    expect(lines).toContainEqual({ milestone: "create", from: "list", to: "form" });
    expect(lines).toContainEqual({ milestone: "confirm", from: "form-confirm", to: "done" });
    expect(lines.some((l) => l.milestone === "num")).toBe(false);
  });

  it("names milestones by their zone, field, key, menu item or entry", () => {
    const s = exampleFull();
    const v = s.variants[0];
    expect(milestoneTitle(s, v, { id: "a", scene: "home", on: { zone: "home-inbox" } })).toBe("Входящие");
    expect(milestoneTitle(s, v, { id: "b", scene: "form", on: "enter" })).toMatch(/^Вход на сцену/);
    expect(milestoneTitle(s, v, { id: "c", scene: "list", on: { key: "list-ctrl-n" } })).toBe("Ctrl+N");
  });
});

describe("milestone commands", () => {
  it("a transition becomes a milestone and a line; putting it again keeps the one milestone", () => {
    const { s, route } = withNewRoute();
    const a = addMilestone(s, MON, route, "home", { zone: "home-inbox" })!;
    expect(routeIn(a.scenario, MON, route)!.milestones).toEqual([{ id: "m1", scene: "home", on: { zone: "home-inbox" } }]);
    expect(routeLines(a.scenario, MON, routeIn(a.scenario, MON, route)!)).toEqual([{ milestone: "m1", from: "home", to: "list" }]);
    const again = addMilestone(a.scenario, MON, route, "home", { zone: "home-inbox" })!;
    expect(again.scenario).toBe(a.scenario);
    expect(again.id).toBe("m1");
  });

  it("a click toggles a milestone; removing one takes its arrows with it", () => {
    const { s, route } = withNewRoute();
    let d = toggleMilestone(s, MON, route, "form", { field: "num" })!.scenario;
    d = toggleMilestone(d, MON, route, "form", { zone: "form-save-close" })!.scenario;
    d = addRouteLink(d, MON, route, "m1", "m2")!;
    expect(routeIn(d, MON, route)!.links).toEqual([{ from: "m1", to: "m2" }]);
    const off = toggleMilestone(d, MON, route, "form", { field: "num" })!;
    expect(off.id).toBeNull();
    expect(routeIn(off.scenario, MON, route)!.milestones.map((m) => m.id)).toEqual(["m2"]);
    expect(routeIn(off.scenario, MON, route)!.links).toEqual([]);
    expect(removeMilestone(off.scenario, MON, route, "nope")).toBeNull();
  });

  it("refuses an arrow to itself, a repeated one and one to an unknown milestone; takes `out:<scene>`", () => {
    const { s, route } = withNewRoute();
    const d = addMilestone(s, MON, route, "form", { field: "num" })!.scenario;
    expect(addRouteLink(d, MON, route, "m1", "m1")).toBeNull();
    expect(addRouteLink(d, MON, route, "m1", "m9")).toBeNull();
    const out = addRouteLink(d, MON, route, "m1", "out:form")!;
    expect(addRouteLink(out, MON, route, "m1", "out:form")).toBeNull();
  });

  it("moves a transition to another action and sets the way it is counted", () => {
    const { s, route } = withNewRoute();
    let d = addMilestone(s, MON, route, "list", { zone: "list-create" })!.scenario;
    d = setMilestoneVia(d, MON, route, "m1", "pointer")!;
    expect(routeIn(d, MON, route)!.milestones[0].via).toBe("pointer");
    d = moveMilestone(d, MON, route, "m1", { key: "list-ctrl-n" })!;
    expect(routeIn(d, MON, route)!.milestones[0]).toEqual({ id: "m1", scene: "list", on: { key: "list-ctrl-n" } });
    d = setMilestoneVia(d, MON, route, "m1", undefined)!;
    expect(routeIn(d, MON, route)!.milestones[0].via).toBeUndefined();
  });

  it("a route laid by arrows from the start to the finale passes the checks", () => {
    const { s, route } = withNewRoute();
    let d = s;
    for (const [scene, zone] of [["home", "home-inbox"], ["list", "list-create"], ["form", "form-save-close"], ["form-confirm", "confirm-ok"]] as const) {
      d = addMilestone(d, MON, route, scene, { zone })!.scenario;
    }
    const out = validateScenario(d, { mode: "archive", files: archiveFilesOf(d) });
    expect(out.issues.filter((x) => x.where.kind === "route" && x.where.route === route && x.level === "error")).toEqual([]);
  });
});

describe("scenes of a route", () => {
  /**
   * A new route laid by milestones, each `[scene, zone]` or `[scene, { field }]`.
   *
   * @param marks - The milestones in the order they are put.
   * @returns The scenario and the route.
   */
  function laid(marks: [string, { zone: string } | { field: string }][]) {
    const { s, route } = withNewRoute();
    let d = s;
    for (const [scene, on] of marks) d = addMilestone(d, MON, route, scene, on)!.scenario;
    return { d, r: routeIn(d, MON, route)! };
  }

  it("follows the transitions from the start; a field without an arrow joins its scene's visit, not a row of its own", () => {
    const { d, r } = laid([
      ["home", { zone: "home-inbox" }], ["list", { zone: "list-create" }], ["form", { zone: "form-save" }],
      ["form-confirm", { zone: "confirm-ok" }], ["form", { field: "num" }],
    ]);
    const rows = routeWalk(d, MON, r);
    expect(rows.map((x) => x.scene)).toEqual(["home", "list", "form", "form-confirm", "done"]);
    expect(rows.map((x) => x.exit?.label)).toEqual(["клик «Входящие»", "клик «+ Создать»", "клик «Сохранить»", "клик «Зарегистрировать»", undefined]);
    expect(rows[2].milestones).toBe(2);
    expect(rows[4].milestones).toBe(0);
  });

  it("gives a scene entered again a row again when the path of the checks returns to it", () => {
    const { d, r } = laid([
      ["home", { zone: "home-inbox" }], ["list", { zone: "list-create" }], ["form", { zone: "form-corr" }],
      ["form-dir", { zone: "dir-choose" }], ["form", { zone: "form-save" }], ["form-confirm", { zone: "confirm-ok" }],
    ]);
    const path = ["home", "list", "form", "form-dir", "form", "form-confirm", "done"];
    const rows = routeWalk(d, MON, r, { scenes: path, steps: [] });
    expect(rows.map((x) => x.scene)).toEqual(path);
    expect(rows[2].exit?.label).toBe("клик «Справочник корреспондентов»");
    expect(rows[4].exit?.label).toBe("клик «Сохранить»");
  });

  it("names the action of the found path where the route has no transition milestone", () => {
    const { d, r } = laid([["form", { field: "num" }], ["form", { zone: "form-save" }]]);
    const steps = [
      { scene: "home", action: "home-inbox" }, { scene: "list", action: "list-create" },
      { scene: "form", action: "field:num", via: "type" as const }, { scene: "form", action: "form-save" },
      { scene: "form-confirm", action: "confirm-ok" },
    ];
    const rows = routeWalk(d, MON, r, { scenes: ["home", "list", "form", "form-confirm", "done"], steps });
    expect(rows.map((x) => x.exit?.label)).toEqual(["клик «Входящие»", "клик «+ Создать»", "клик «Сохранить»", "клик «Зарегистрировать»", undefined]);
    expect(rows.map((x) => x.exit?.milestone === undefined)).toEqual([true, true, false, true, true]);
    expect(rows[2].milestones).toBe(2);
  });

  it("puts a scene the walk never enters at the end, with its milestones", () => {
    const { d, r } = laid([["home", { zone: "home-inbox" }], ["form", { field: "num" }]]);
    expect(routeWalk(d, MON, r).map((x) => [x.scene, x.milestones])).toEqual([["home", 1], ["list", 0], ["form", 1]]);
  });
});

describe("recording", () => {
  it("plays the device without its routes", () => {
    const s = exampleFull();
    expect(recordingScenario(s, MON).variants[0].routes).toEqual([]);
    expect(s.variants[0].routes!.length).toBe(3);
  });

  it("is blocked only by what breaks the run: no scenes or an error outside the routes, never a route error", () => {
    const s = exampleFull();
    const routeError: ValidationIssue = { level: "error", message: "не доходит", where: { kind: "route", device: MON, route: "r1" } };
    const sceneError: ValidationIssue = { level: "error", message: "нет картинки", where: { kind: "scene", device: MON, scene: "home" } };
    const warning: ValidationIssue = { level: "warning", message: "нет вех", where: { kind: "goal" } };
    expect(recordBlocker(s, [], MON)).toBeNull();
    expect(recordBlocker(s, [routeError, warning], MON)).toBeNull();
    expect(recordBlocker(s, [routeError, sceneError], MON)).toBe(RECORD_FIX_ERRORS);
    expect(recordBlocker(s, [], "nowhere")).toBe(RECORD_NO_SCENES);
    const empty = { ...s, variants: s.variants.map((v) => ({ ...v, scenes: [] })) };
    expect(recordBlocker(empty, [], MON)).toBe(RECORD_NO_SCENES);
  });

  it("turns accepted actions and field commits into steps; misses, menus, refusals and the fouling action are left out", () => {
    const v = exampleFull().variants[0];
    const events: SimEvent[] = [
      { t: 0, type: "enter", scene: "home" },
      { t: 1, type: "miss", scene: "home", x: 1, y: 1 },
      { t: 2, type: "action", scene: "home", id: "home-inbox" },
      { t: 3, type: "menu", scene: "list", menu: "main", item: "file", open: true, via: "pointer" },
      { t: 4, type: "action", scene: "list", id: "create", menu: "file" },
      { t: 5, type: "value", scene: "form", field: "num", value: "1", correct: false },
      { t: 6, type: "value", scene: "form", field: "topic", value: "x", correct: true },
      { t: 7, type: "value", scene: "form", field: "num", value: "ВХ-1183", correct: true },
      { t: 8, type: "blocked", scene: "form", id: "form-save" },
      { t: 9, type: "action", scene: "form", id: "form-cancel", step: "foul", error: "Отменил" },
    ];
    expect(recordedSteps(events, v)).toEqual([
      { scene: "home", on: { zone: "home-inbox" } },
      { scene: "list", on: { menu: "file", item: "create" } },
      { scene: "form", on: { field: "topic" } },
      { scene: "form", on: { field: "num" } },
    ]);
    // The marks of the same protocol: «веха N» in the order of the milestones, «шаг» on the menu and the replaced value;
    // the miss, the refusal and the fouling action keep their own rows' marks.
    const tags = recordTags(events, v);
    expect([...tags.entries()].sort((a, b) => a[0] - b[0]).map(([i, t]) => `${i}:${t.text}`)).toEqual([
      "2:веха 1", "3:шаг", "4:веха 2", "5:шаг", "6:веха 3", "7:веха 4",
    ]);
  });

  it("puts a second milestone on entering a scene; with two the circle takes none (decision 98)", () => {
    const { s, route } = withNewRoute();
    const one = toggleMilestone(s, MON, route, "form", "enter")!;
    const two = addEntryMilestone(one.scenario, MON, route, "form")!;
    const r = routeIn(two.scenario, MON, route)!;
    expect(entryCount(r, "form")).toBe(2);
    expect(two.id).not.toBe(one.id);
    // The circle cannot tell which of two to take: nothing changes; each goes by its flag.
    expect(toggleMilestone(two.scenario, MON, route, "form", "enter")).toBeNull();
    const back = removeMilestone(two.scenario, MON, route, two.id)!;
    expect(entryCount(routeIn(back, MON, route)!, "form")).toBe(1);
    // With one left the circle removes it again.
    expect(entryCount(routeIn(toggleMilestone(back, MON, route, "form", "enter")!.scenario, MON, route)!, "form")).toBe(0);
    expect(addEntryMilestone(s, MON, route, "nowhere")).toBeNull();
  });

  it("joins the steps to the route: reuses milestones on the same event, chains the order, keeps what was there", () => {
    const { s, route } = withNewRoute();
    const d = addMilestone(s, MON, route, "list", { zone: "list-create" })!.scenario;
    const r = mergeRecorded(d, MON, route, [
      { scene: "home", on: { zone: "home-inbox" } },
      { scene: "list", on: { zone: "list-create" } },
      { scene: "form", on: { field: "num" } },
      { scene: "list", on: { zone: "list-create" } },
    ])!;
    expect(r.added).toBe(2);
    const after = routeIn(r.scenario, MON, route)!;
    expect(after.milestones.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    expect(after.links).toEqual([{ from: "m2", to: "m1" }, { from: "m1", to: "m3" }]);
    expect(mergeRecorded(d, MON, route, [])).toBeNull();
  });
});

describe("layout of the map", () => {
  it("puts the main path from the start to the finale in one row, loops above and branches below", () => {
    const s = exampleFull();
    const lay = layoutMap(s, s.variants[0]);
    expect(lay.main).toEqual(["home", "list", "form", "form-confirm", "done"]);
    const main = lay.main.map((id) => lay.places.get(id)!);
    expect(new Set(main.map((p) => p.row)).size).toBe(1);
    expect(main.map((p) => p.col)).toEqual([0, 1, 2, 3, 4]);
    const row = main[0].row;
    // «Справочник» returns to the card: a loop, above; «Документ удалён» leads nowhere back: a branch, below.
    expect(lay.places.get("form-dir")!.row).toBeLessThan(row);
    expect(lay.places.get("deleted")!.row).toBeGreaterThan(row);
    const cells = [...lay.places.values()].map((p) => `${p.col}:${p.row}`);
    expect(new Set(cells).size).toBe(cells.length);
    expect(lay.places.size).toBe(s.variants[0].scenes.length);
  });
});
