/**
 * @module features/sim-editor/__tests__/routes-edit
 * @description Route commands of the scenario editor and the numbers of the routes (step Р2; cards 3.16, 10.1 – 10.3,
 * 10.27; decisions Э7-7, Э7-8): adding, renaming, rating, duplicating, moving and deleting a route; the numbers the Web
 * Worker answers are those of `routeCost` / `optimumOf` on the main thread, and a search that hits the state limit
 * reads «limit» («не посчитано»).
 */
import { describe, expect, it } from "vitest";
import { optimumOf, routeCost } from "@shared/sim/optimum";
import { playable } from "@shared/sim/variant";
import { validateScenario } from "@shared/sim/validate";
import {
  addRoute, deleteRoute, duplicateRoute, isRating, moveRoute, routeScenes, setRouteProps,
} from "../document/routes";
import { deviceOptimum } from "../routes/optimum-calc";
import { routeAddMenu, routeRowMenu } from "../tree/row-menus";
import { addDevice } from "../document/devices";
import { archiveFilesOf, exampleFull } from "../../../../../tests/helpers/sim-example";

const MON = "monitor-wuxga";

/**
 * The route ids of the monitor.
 *
 * @param s - The scenario.
 * @returns The ids in order.
 */
const ids = (s: ReturnType<typeof exampleFull>) => s.variants.find((v) => v.id === MON)!.routes!.map((r) => r.id);

describe("route commands", { timeout: 20_000 }, () => {
  it("adds an empty route «Маршрут N» with rating 1 and a scenario-unique id", () => {
    const s = exampleFull();
    const r = addRoute(s, MON)!;
    const route = r.scenario.variants.find((v) => v.id === MON)!.routes!.find((x) => x.id === r.id)!;
    expect(route).toMatchObject({ title: "Маршрут 4", rating: 1, milestones: [], links: [], traps: [] });
    expect(ids(s)).not.toContain(r.id);
    expect(addRoute(s, "nope")).toBeNull();
  });

  it("an empty new route is a warning, not an error: any run reaching the goal would pass it", () => {
    const r = addRoute(exampleFull(), MON)!;
    const out = validateScenario(r.scenario, { mode: "archive", files: archiveFilesOf(r.scenario) });
    expect(out.errors).toEqual([]);
    expect(out.issues).toContainEqual({
      level: "warning",
      message: "Маршрут «Маршрут 4»: нет вех — его засчитывает любой прогон, дошедший до цели",
      where: { kind: "route", device: MON, route: r.id },
    });
  });

  it("renames and rates a route; empty names and ratings outside (0; 1] are refused", () => {
    const s = exampleFull();
    const id = ids(s)[0];
    const t = setRouteProps(s, MON, id, { title: "  Через меню  " })!;
    expect(t.variants[0].routes![0].title).toBe("Через меню");
    expect(setRouteProps(s, MON, id, { title: " " })).toBeNull();
    expect(setRouteProps(s, MON, id, { rating: 0.5 })!.variants[0].routes![0].rating).toBe(0.5);
    expect(setRouteProps(s, MON, id, { rating: 0 })).toBeNull();
    expect(setRouteProps(s, MON, id, { rating: 1.2 })).toBeNull();
    expect(isRating(1)).toBe(true);
    expect(isRating(0)).toBe(false);
  });

  it("duplicates a route right after it with its milestones, moves it and deletes it", () => {
    const s = exampleFull();
    const first = ids(s)[0];
    const d = duplicateRoute(s, MON, first)!;
    expect(ids(d.scenario)).toEqual([first, d.id, ...ids(s).slice(1)]);
    const copy = d.scenario.variants[0].routes![1];
    expect(copy.milestones).toEqual(s.variants[0].routes![0].milestones);
    expect(copy.title).not.toBe(s.variants[0].routes![0].title);
    const down = moveRoute(d.scenario, MON, first, 1)!;
    expect(ids(down).slice(0, 2)).toEqual([d.id, first]);
    expect(moveRoute(s, MON, first, -1)).toBeNull();
    expect(ids(deleteRoute(d.scenario, MON, d.id)!)).toEqual(ids(s));
    expect(deleteRoute(s, MON, "nope")).toBeNull();
  });

  it("the scenes of a route follow its milestones", () => {
    const r = exampleFull().variants[0].routes![0];
    const scenes = routeScenes(r);
    expect(scenes.reduce((n, x) => n + x.milestones, 0)).toBe(r.milestones.filter((m) => m.scene !== undefined).length);
  });

  it("the row menu shows the route on the map and records it (stage Э8); «В устройство: …» appears with several devices", () => {
    const menu = routeRowMenu({ canMoveUp: false, canMoveDown: true });
    const by = (label: string) => menu.find((e) => "label" in e && e.label === label) as { disabled?: unknown } | undefined;
    expect(by("Переместить вверх")?.disabled).toBeTruthy();
    expect(by("Показать на карте")?.disabled).toBeFalsy();
    expect(by("Записать маршрут…")?.disabled).toBeFalsy();
    expect(by("Удалить")?.disabled).toBeFalsy();
    expect(routeAddMenu(exampleFull())).toEqual([]);
    const two = addDevice(exampleFull(), "laptop")!.scenario;
    expect(routeAddMenu(two).map((e) => ("label" in e ? e.label : ""))).toHaveLength(2);
  });
});

describe("the numbers of the routes", { timeout: 60_000 }, () => {
  it("are those of routeCost and optimumOf on the main thread", () => {
    const s = exampleFull();
    const play = playable(s, MON);
    const got = deviceOptimum(s, MON);
    const opt = optimumOf(play);
    expect(got.best?.route).toBe(opt.best?.route);
    expect(got.best?.cost).toBe(opt.best?.cost);
    for (const r of play.routes) {
      const c = routeCost(play, r);
      const n = got.routes.find((x) => x.route === r.id)!;
      expect(n.status).toBe(c.status);
      if (c.status === "found") {
        expect(n.cost).toBe(c.cost);
        expect(n.actions).toBe(c.steps.length);
        expect(n.scenes).toEqual(c.scenes);
      }
    }
  });

  it("a search that hits the state limit reads «limit»", () => {
    const got = deviceOptimum(exampleFull(), MON, 1);
    expect(got.routes.every((x) => x.status === "limit" || x.status === "none")).toBe(true);
    expect(got.routes.some((x) => x.status === "limit")).toBe(true);
    expect(got.best).toBeNull();
  });
});
