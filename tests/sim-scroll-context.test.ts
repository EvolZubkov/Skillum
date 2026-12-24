/**
 * @module tests/sim-scroll-context
 * @description A context menu on a scrolling list (card 18.10, decision 111; v2-design.md, subsection 1.4): the menu
 * on the element acts on every row, a row — a zone inside the element — overrides the reactions of its items
 * (`place.rows`), the other rows behave by the place. The engine, the replay, the optimum, the map transitions and the
 * checks see the row.
 */
import { describe, expect, it } from "vitest";
import { createRun, type SimRun } from "@shared/sim/engine";
import { decodeProtocol, encodeProtocol } from "@shared/sim/protocol-codec";
import { replayRun } from "@shared/sim/replay";
import { itemReactions, itemReactionSets } from "@shared/sim/menus";
import { sceneTransitions } from "@shared/sim/transitions";
import { validateScenario } from "@shared/sim/validate";
import { archiveFilesOf } from "./helpers/sim-example";
import type { MenuPlace, Scenario } from "@shared/sim/contract";
import { manualClock } from "./helpers/sim-drive";
import { dirScene, DIR_SCENE, FRAME, ROW_H, ROWS, withScrollList } from "./helpers/sim-scroll";

/** The row «ООО «Ромашка»»: row 32 of the list. */
const ROMASHKA_Y = 31 * ROW_H;
const FROM_DIR = { startScene: DIR_SCENE };
const ROW_MENU = "dir-row-menu";

/** The list with «Меню строки справочника» on the element and «Выбрать» of its own at «ООО «Ромашка»». */
function withRowMenu(mutate?: (s: Scenario, place: MenuPlace) => void): Scenario {
  return withScrollList((s) => {
    s.menus!.push({
      id: ROW_MENU, title: "Меню строки справочника", kind: "context", items: [
        { id: "dir-pick-row", title: "Выбрать", key: "В", branches: [{ effects: [{ fail: { message: "Выбран не тот корреспондент" } }] }] },
        { id: "dir-copy-inn", title: "Копировать ИНН", key: "К" },
      ],
    });
    s.media.push({ id: "dir-row-menu-img", title: "Меню строки", file: "media/dir-row-menu.png", w: 320, h: 96 });
    const place: MenuPlace = {
      menu: ROW_MENU, on: [`element:${ROWS}`],
      levels: [{ item: ROW_MENU, media: "dir-row-menu-img", x: 900, y: 500, items: [
        { item: "dir-pick-row", x: 900, y: 500, w: 320, h: 48 },
        { item: "dir-copy-inn", x: 900, y: 548, w: 320, h: 48 },
      ] }],
      rows: { "dir-romashka": { "dir-pick-row": { branches: [{ effects: [{ set: "corr", value: "ООО «Ромашка»" }, { goto: "form" }] }] } } },
    };
    const sc = dirScene(s);
    sc.menus = [...(sc.menus ?? []), place];
    mutate?.(s, place);
  });
}

function start(s: Scenario): SimRun {
  return createRun(s, { now: manualClock().now, startScene: DIR_SCENE });
}

/** The stage point of a row of the list at the current position. */
const rowPoint = (run: SimRun, y: number) => ({ x: FRAME.x + 100, y: FRAME.y + y + ROW_H / 2 - run.scrollPos(ROWS) });
const mid = (f: { x: number; y: number; w: number; h: number }): [number, number] => [f.x + f.w / 2, f.y + f.h / 2];

describe("контекстное меню на прокручиваемом списке (карточка 18.10)", () => {
  it("правый клик по своей строке открывает меню элемента у строки: «Выбрать» идёт по реакциям строки", () => {
    const s = withRowMenu();
    const run = start(s);
    run.scroll(ROWS, ROMASHKA_Y, "wheel");
    const p = rowPoint(run, ROMASHKA_Y);
    run.click(p.x, p.y, "rightclick");
    const view = run.menuView()!;
    expect(view).toMatchObject({ menu: ROW_MENU, on: "zone:dir-romashka" });
    run.click(...mid(view.levels[0].items[0]));
    expect(run.scene().id).toBe("form");
    expect(run.result().events.find((e) => e.type === "menu" && e.open)).toMatchObject({ menu: ROW_MENU, on: "zone:dir-romashka", via: "pointer" });
  });

  it("любая другая строка — по месту на элементе: «Выбрать» — провал задания", () => {
    const s = withRowMenu();
    const run = start(s);
    run.click(FRAME.x + 100, FRAME.y + ROW_H / 2, "rightclick");
    const view = run.menuView()!;
    expect(view.menu).toBe(ROW_MENU);
    expect(view.on).toBe(`element:${ROWS}`);
    run.click(...mid(view.levels[0].items[0]));
    expect(run.result().events.find((e) => e.type === "goal")).toMatchObject({ outcome: "fail", end: "abort" });
  });

  it("остальные пункты строки — как на всех строках; переопределение места тоже доходит до строки", () => {
    const s = withRowMenu((_s, place) => { place.override = { "dir-copy-inn": { branches: [{ effects: [{ goto: "home" }] }] } }; });
    const place = dirScene(s).menus!.find((p) => p.menu === ROW_MENU)!;
    const copy = s.menus!.find((m) => m.id === ROW_MENU)!.items[1];
    expect(itemReactions(place, copy, "dir-romashka")).toEqual({ branches: [{ effects: [{ goto: "home" }] }] });
    const pick = s.menus!.find((m) => m.id === ROW_MENU)!.items[0];
    expect(itemReactionSets(place, pick).map((x) => x.row)).toEqual([undefined, "dir-romashka"]);
  });

  it("Shift+F10 на строке в фокусе открывает меню элемента у строки", () => {
    const s = withRowMenu((x) => { dirScene(x).focus = { order: ["zone:dir-romashka"] }; });
    const run = start(s);
    run.key("Tab");
    expect(run.focused()).toBe("zone:dir-romashka");
    run.key("Shift+F10");
    expect(run.menuView()).toMatchObject({ menu: ROW_MENU, on: "zone:dir-romashka" });
    run.key("Enter");
    expect(run.scene().id).toBe("form");
  });

  it("переигрывание и выгрузка LMS открывают меню на той же строке", () => {
    const s = withRowMenu();
    const run = start(s);
    run.scroll(ROWS, ROMASHKA_Y, "wheel");
    const p = rowPoint(run, ROMASHKA_Y);
    run.click(p.x, p.y, "rightclick");
    run.click(...mid(run.menuView()!.levels[0].items[0]));
    run.exit();
    const result = run.result();
    const verdict = replayRun(s, result, FROM_DIR);
    expect(verdict.consistent).toBe(true);
    const lms = decodeProtocol(encodeProtocol(result.events, result.durationMs))!;
    expect(replayRun(s, { ...result, events: lms.events }, FROM_DIR).consistent).toBe(true);
  });

  it("карта видит переход строки отдельной стрелкой с её именем", () => {
    const s = withRowMenu();
    const scenes = new Set(s.variants[0].scenes.map((x) => x.id));
    const menu = sceneTransitions(s, dirScene(s), scenes).filter((t) => t.source.kind === "menu");
    const pairs = menu.map((t) => [t.source.kind === "menu" ? t.source.row ?? null : null, "scene" in t.to ? t.to.scene : "fail" in t.to ? "fail" : "finish"]);
    expect(pairs).toEqual(expect.arrayContaining([[null, "fail"], ["dir-romashka", "form"]]));
    const row = menu.find((t) => t.source.kind === "menu" && t.source.row)!;
    expect(row.source.kind === "menu" && row.source.title).toContain("строка «ООО «Ромашка»»");
  });

  it("проверки: строка — зона внутри элемента меню, пункт из описания, без своего правого клика и второго меню", () => {
    const errs = (s: Scenario) => validateScenario(s, { mode: "archive", files: archiveFilesOf(s) }).errors.filter((m) => /строк|два контекстных/.test(m));
    expect(errs(withRowMenu())).toEqual([]);
    expect(errs(withRowMenu((_s, p) => { p.rows = { nope: { "dir-pick-row": { otherwise: [] } } }; })).join(" ")).toContain("строки «nope»");
    expect(errs(withRowMenu((x, p) => {
      dirScene(x).zones!.push({ id: "dir-out", title: "Вне списка", x: 10, y: 10, w: 10, h: 10 });
      p.rows = { "dir-out": { "dir-pick-row": { otherwise: [] } } };
    })).join(" ")).toContain("не строка элемента");
    expect(errs(withRowMenu((_s, p) => { p.rows = { "dir-romashka": { ghost: { otherwise: [] } } }; })).join(" ")).toContain("пункт «ghost»");
    expect(errs(withRowMenu((x) => { dirScene(x).zones!.find((z) => z.id === "dir-romashka")!.action = "rightclick"; })).join(" ")).toContain("своё действие «правый клик»");
  });
});
