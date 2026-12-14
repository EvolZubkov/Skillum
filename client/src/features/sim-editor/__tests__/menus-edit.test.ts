/**
 * @module features/sim-editor/__tests__/menus-edit
 * @description Plan Э7, task 5: the commands of menu descriptions and places (cards 7.3 – 7.9, 7.12) on the example
 * «Регистрация письма», whose «Входящие» hold the menu bar with the level «Файл».
 */
import { describe, it, expect } from "vitest";
import type { Scenario, Scene } from "@shared/sim/contract";
import { validateScenario } from "@shared/sim/validate";
import { archiveFilesOf, exampleFull } from "../../../../../tests/helpers/sim-example";
import {
  addMenuDef, addMenuItem, levelItems, menuWhere, placeMenu, placeOf, removeMenuDef, removeMenuItem, removeMenuPlace,
  setContextOn, setItemFrame, setLevel, setMenuDef, setMenuItem, setOverride,
} from "../document/menus";
import { pictureAt } from "../canvas/menu-layer";

/** The scene holding the menu bar `main`. */
function barScene(s: Scenario): { device: string; scene: string; sc: Scene } {
  for (const v of s.variants) {
    for (const sc of v.scenes) if (sc.menus?.some((p) => p.menu === "main")) return { device: v.id, scene: sc.id, sc };
  }
  throw new Error("no bar");
}

const sceneIn = (s: Scenario, device: string, scene: string) => s.variants.find((v) => v.id === device)!.scenes.find((x) => x.id === scene)!;
const errors = (s: Scenario) => validateScenario(s, { mode: "archive", files: archiveFilesOf(s) }).issues.filter((i) => i.level === "error").map((i) => i.message);

// The first validation loads the whole checker: under a loaded run it can pass the default 5 s.
describe("описание меню (7.7)", { timeout: 20_000 }, () => {
  it("новое описание, пункт, подпись, клавиша и подменю", () => {
    const s = exampleFull();
    const a = addMenuDef(s, "context");
    expect(a.scenario.menus!.at(-1)).toMatchObject({ id: a.id, kind: "context", title: "Контекстное меню", items: [] });
    const b = addMenuItem(a.scenario, a.id)!;
    const c = setMenuItem(b.scenario, a.id, b.id, { title: "Открыть", key: "о" })!;
    expect(c.menus!.at(-1)!.items[0]).toMatchObject({ title: "Открыть", key: "О" });
    expect(setMenuItem(c, a.id, b.id, { key: "ОК" })).toBeNull();
    expect(setMenuItem(c, a.id, b.id, { submenu: "main" })).toBeNull();
    expect(setMenuItem(c, a.id, b.id, { submenu: "file" })!.menus!.at(-1)!.items[0].submenu).toBe("file");
    expect(setMenuDef(c, a.id, { title: " " })).toBeNull();
    expect(setMenuDef(c, a.id, { wrap: true })!.menus!.at(-1)!.wrap).toBe(true);
  });

  it("убранный пункт уносит свою рамку", () => {
    const s = exampleFull();
    const { device, scene } = barScene(s);
    const a = removeMenuItem(s, "file", "open")!;
    const lvl = placeOf(sceneIn(a, device, scene), "main")!.levels![0];
    expect(lvl.items.map((f) => f.item)).toEqual(["create", "print"]);
    expect(errors(a)).toEqual(errors(s));
  });

  it("убранное описание уносит места, уровни и подменю", () => {
    const s = exampleFull();
    const { device, scene } = barScene(s);
    const a = removeMenuDef(s, "file")!;
    expect(a.menus!.map((m) => m.id)).toEqual(["main"]);
    expect(a.menus![0].items[0].submenu).toBeUndefined();
    expect(placeOf(sceneIn(a, device, scene), "main")!.levels).toBeUndefined();
    expect(removeMenuDef(a, "main")!.variants.flatMap((v) => v.scenes).some((x) => x.menus)).toBe(false);
  });
});

describe("место меню (7.3 – 7.5, 7.8)", () => {
  it("вторая строка меню на сцену не ставится, выпадающее — не место", () => {
    const s = exampleFull();
    const { device, scene } = barScene(s);
    const bar2 = addMenuDef(s, "bar");
    expect(placeMenu(bar2.scenario, device, scene, bar2.id)).toBeNull();
    expect(placeMenu(s, device, scene, "file")).toBeNull();
    const ctx = addMenuDef(s, "context");
    const placed = placeMenu(ctx.scenario, device, scene, ctx.id)!;
    expect(placeOf(sceneIn(placed, device, scene), ctx.id)).toEqual({ menu: ctx.id, on: [] });
    expect(removeMenuPlace(placed, device, scene, ctx.id)).toEqual(ctx.scenario);
  });

  it("рамки — в порядке описания; убрать рамку", () => {
    const s = exampleFull();
    const { device, scene } = barScene(s);
    const a = setItemFrame(s, device, scene, "main", "file", "create", null)!;
    const b = setItemFrame(a, device, scene, "main", "file", "create", { x: 29, y: 138, w: 384, h: 60 })!;
    expect(placeOf(sceneIn(b, device, scene), "main")!.levels![0].items.map((f) => f.item)).toEqual(["create", "open", "print"]);
    expect(setItemFrame(s, device, scene, "main", "file", "нет-такого", { x: 0, y: 0, w: 1, h: 1 })).toBeNull();
    expect(levelItems(s, "main", "file").map((it) => it.id)).toEqual(["create", "open", "print"]);
  });

  it("сдвиг уровня двигает рамки его пунктов", () => {
    const s = exampleFull();
    const { device, scene, sc } = barScene(s);
    const before = placeOf(sc, "main")!.levels![0];
    const a = setLevel(s, device, scene, "main", "file", { x: before.x + 10, y: before.y + 5 })!;
    const after = placeOf(sceneIn(a, device, scene), "main")!.levels![0];
    expect(after.items[0].x - before.items[0].x).toBe(10);
    expect(after.items[0].y - before.items[0].y).toBe(5);
  });

  it("объекты контекстного меню: «Вся сцена» исключает остальные; переопределение и возврат", () => {
    const s = exampleFull();
    const { device, scene } = barScene(s);
    const ctx = addMenuDef(s, "context");
    const placed = placeMenu(ctx.scenario, device, scene, ctx.id)!;
    const on = setContextOn(placed, device, scene, ctx.id, ["zone:a", "scene"])!;
    expect(placeOf(sceneIn(on, device, scene), ctx.id)!.on).toEqual(["scene"]);
    const o = setOverride(s, device, scene, "main", "file", { branches: [{ effects: [{ goto: scene }] }] })!;
    expect(placeOf(sceneIn(o, device, scene), "main")!.override).toBeDefined();
    expect(placeOf(sceneIn(setOverride(o, device, scene, "main", "file", null)!, device, scene), "main")!.override).toBeUndefined();
    expect(menuWhere(s, "file")).toEqual([{ device, scene, place: "main", level: "file" }]);
  });
});

describe("двойной клик по картинке уровня (7.4, 7.5)", () => {
  it("находит уровень под точкой картинки и молчит вне её и у строки меню", () => {
    const s = exampleFull();
    const { sc } = barScene(s);
    const lvl = placeOf(sc, "main")!.levels![0];
    const media = s.media.find((m) => m.id === lvl.media)!;
    const view = { menu: "main", level: lvl.item };
    expect(pictureAt(s, sc, view, [lvl.x + 1, lvl.y + 1])).toEqual({ level: lvl.item });
    expect(pictureAt(s, sc, view, [lvl.x + media.w, lvl.y + media.h])).toEqual({ level: lvl.item });
    expect(pictureAt(s, sc, view, [lvl.x + media.w + 1, lvl.y])).toBeNull();
    expect(pictureAt(s, sc, { menu: "main" }, [lvl.x + 1, lvl.y + 1])).toBeNull();
  });
});
