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
  addMenuDef, addMenuItem, framePick, framesBlocked, levelItems, levelMenu, menuWhere, placeLevel, placeMenu, placeOf, removeMenuDef,
  removeMenuItem, removeMenuPlace, setContextOn, setItemFrame, setLevel, setMenuDef, setMenuItem, setOverride,
} from "../document/menus";
import { pictureAt } from "../canvas/menu-layer";
import { buildTree, type TreeItem } from "../tree/tree-model";
import { menuDefRowMenu, menuFrameRowMenu, menuLevelRowMenu, menuPlaceRowMenu } from "../tree/row-menus";
import type { MenuDividerEntry, MenuEntry } from "../window/menus";

/** The labels of the items of a menu, with the divider as «—». */
const labels = (entries: (MenuEntry | MenuDividerEntry)[]) => entries.map((e) => (e.kind === "divider" ? "—" : e.label));

/** Every row of a tree, depth first. */
const rowsOf = (it: TreeItem): TreeItem[] => [it, ...(it.children ?? []).flatMap(rowsOf)];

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

describe("меню строк меню в дереве (карточка 3.24)", () => {
  it("пункты меню описания, места, уровня и рамки; Delete — у последнего пункта", () => {
    expect(labels(menuDefRowMenu())).toEqual(["Переименовать", "—", "Удалить"]);
    expect(labels(menuPlaceRowMenu(false))).toEqual(["Открыть описание", "Расставить рамки", "—", "Убрать со сцены"]);
    expect(labels(menuLevelRowMenu(false))).toEqual(["Открыть описание", "—", "Расставить рамки", "Заменить картинку…", "—", "Удалить уровень"]);
    expect(labels(menuFrameRowMenu("open"))).toEqual(["Расставить рамки", "—", "Убрать рамку"]);
    for (const m of [menuDefRowMenu(), menuPlaceRowMenu(false), menuLevelRowMenu(false), menuFrameRowMenu("open")]) {
      const last = m.at(-1) as MenuEntry;
      expect(last).toMatchObject({ shortcut: "Delete", danger: true });
    }
    expect(menuDefRowMenu()[0]).toMatchObject({ shortcut: "F2" });
    const off = menuLevelRowMenu("В описании меню нет пунктов").find((e) => e.kind === "item" && e.command === "pickFrames");
    expect(off).toMatchObject({ disabled: "В описании меню нет пунктов" });
  });

  it("строки описания, места, уровня и рамок открывают меню; рамка знает свой пункт и уровень", () => {
    const s = exampleFull();
    const { scene } = barScene(s);
    const rows = rowsOf(buildTree(s));
    expect(rows.find((r) => r.sel.kind === "menu" && r.sel.menu === "main")?.menu).toBe(true);
    const place = rows.find((r) => r.sel.kind === "menuPlace" && r.sel.scene === scene && r.key.endsWith("menu=main"));
    expect(place?.menu).toBe(true);
    const level = rows.find((r) => r.sel.kind === "menuLevel" && r.sel.scene === scene && !r.key.includes("|pic"));
    expect(level?.menu).toBe(true);
    const lvl = placeOf(sceneIn(s, barScene(s).device, scene), "main")!.levels![0];
    const levelFrames = rowsOf(level!).filter((r) => r.frame);
    expect(levelFrames.map((r) => r.frame)).toEqual(lvl.items.map((f) => ({ level: lvl.item, item: f.item })));
    expect(levelFrames.every((r) => r.menu)).toBe(true);
    const barFrames = (place!.children ?? []).filter((r) => r.frame);
    expect(barFrames.length).toBe((placeOf(sceneIn(s, barScene(s).device, scene), "main")!.items ?? []).length);
    expect(barFrames.every((r) => r.frame!.level === undefined)).toBe(true);
    // The picture row of a level has no menu of its own.
    expect(rowsOf(level!).find((r) => r.key.endsWith("|pic"))?.menu).toBeUndefined();
  });

  it("«Расставить рамки»: уровень места, причины недоступности и пункт, с которого начинается режим", () => {
    const s = exampleFull();
    const { device, scene } = barScene(s);
    const at = { device, scene, menu: "main" };
    expect(placeLevel(s, "main")).toBeUndefined();
    const ctx = addMenuDef(s, "context");
    expect(placeLevel(ctx.scenario, ctx.id)).toBe(ctx.id);
    expect(framesBlocked(ctx.scenario, { device, scene, menu: ctx.id }, ctx.id)).toBe("В описании меню нет пунктов");
    const withItem = addMenuItem(ctx.scenario, ctx.id)!.scenario;
    const placed = placeMenu(withItem, device, scene, ctx.id)!;
    expect(framesBlocked(placed, { device, scene, menu: ctx.id }, ctx.id)).toBe("Сначала выберите картинку меню");
    expect(framesBlocked(s, at, undefined)).toBe(false);
    const lvl = placeOf(sceneIn(s, device, scene), "main")!.levels![0];
    expect(framesBlocked(s, at, lvl.item)).toBe(false);
    // The asked frame opens for edits; without one — the first unframed item is drawn.
    const second = lvl.items[1].item;
    expect(framePick(s, at, lvl.item, second)).toEqual({ item: second, edit: true });
    const gone = setItemFrame(s, device, scene, "main", lvl.item, second, null)!;
    expect(framePick(gone, at, lvl.item)).toEqual({ item: second, edit: false });
    expect(framePick(s, at, lvl.item, "нет-такого")).toEqual({ item: lvl.items[0].item, edit: true });
    // «Открыть описание» of a level: the submenu it shows; the root of a context menu — the menu itself.
    expect(levelMenu(s, "main", lvl.item)).toBe("file");
    expect(levelMenu(ctx.scenario, ctx.id, ctx.id)).toBe(ctx.id);
  });
});
