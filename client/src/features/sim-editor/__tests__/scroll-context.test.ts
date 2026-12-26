/**
 * @module features/sim-editor/__tests__/scroll-context
 * @description Card 18.10 in the editor (decision 111): a context menu on a scrolling list — the commands of «Своё у
 * строк», the lists of «Добавить объект» (7.12) and «Переопределить у строки», the row event of the «Реакции» tab, and
 * the rows following their zones through a copy, a duplicate and the removal of an item.
 */
import { describe, it, expect } from "vitest";
import type { MenuPlace, Scenario } from "@shared/sim/contract";
import { dirScene, DIR_SCENE, ROWS, withScrollList } from "../../../../../tests/helpers/sim-scroll";
import { placeMenu, placeOf, removeMenuItem, removeRow, rowZones, setContextOn, setRowOverride } from "../document/menus";
import { reactionsOfEvent, withEvent } from "../document/reactions";
import { eventKey, eventOf, eventTitle } from "../reactions/reactions-model";
import { contextObjectLabel } from "../tree/tree-model";
import { contextObjectItems, contextRowItems } from "../window/context-place-items";
import { duplicateScene } from "../document/commands";
import type { MenuEntry } from "../window/menus";

const MENU = "row-menu";

/** The list with an empty context menu placed on the directory scene. */
function setup(): { s: Scenario; device: string } {
  const base = withScrollList((x) => {
    x.menus!.push({ id: MENU, title: "Меню строки справочника", kind: "context", items: [
      { id: "pick", title: "Выбрать", branches: [{ effects: [{ fail: { message: "Выбран не тот корреспондент" } }] }] },
      { id: "inn", title: "Копировать ИНН" },
    ] });
  });
  const device = base.variants[0].id;
  const s = placeMenu(base, device, DIR_SCENE, MENU)!;
  return { s, device };
}
const placeIn = (s: Scenario): MenuPlace => placeOf(dirScene(s), MENU)!;

describe("контекстное меню на прокрутке в редакторе (карточка 18.10)", () => {
  it("«Добавить объект»: зоны, элементы и вся сцена; добавленный погашен; элемент прокрутки — «все строки»", () => {
    const { s, device } = setup();
    const items = contextObjectItems(dirScene(s), placeIn(s));
    const labels = items.map((e) => (e.kind === "item" ? e.label : e.kind === "label" ? `[${e.label}]` : "—"));
    expect(labels).toContain("[Зоны]");
    expect(labels).toContain("[Элементы]");
    expect(labels).toContain(ROWS);
    expect(labels[labels.length - 1]).toBe("Вся сцена");
    const on = setContextOn(s, device, DIR_SCENE, MENU, [`element:${ROWS}`])!;
    const again = contextObjectItems(dirScene(on), placeIn(on)).find((e): e is MenuEntry => e.kind === "item" && e.arg === `element:${ROWS}`)!;
    expect(again).toMatchObject({ disabled: true, meta: "уже добавлен" });
    expect(contextObjectLabel(on, dirScene(on), `element:${ROWS}`)).toBe(`${ROWS} · все строки`);
  });

  it("«Переопределить у строки»: строки — зоны внутри элемента, у каждой подменю пунктов; своё погашено", () => {
    const { s, device } = setup();
    const on = setContextOn(s, device, DIR_SCENE, MENU, [`element:${ROWS}`])!;
    expect(rowZones(dirScene(on), placeIn(on)).map((z) => z.id)).toEqual(["dir-romashka", "dir-trade"]);
    const own = setRowOverride(on, device, DIR_SCENE, MENU, "dir-romashka", "pick", { branches: [{ effects: [{ goto: "form" }] }] })!;
    const rows = contextRowItems(own, dirScene(own), placeIn(own)).filter((e): e is MenuEntry => e.kind === "item");
    expect(rows.map((r) => [r.label, r.meta])).toEqual([["ООО «Ромашка»", "своё"], ["ООО «Ромашка-Трейд»", undefined]]);
    expect(rows[0].children!.map((c) => [(c as MenuEntry).arg, (c as MenuEntry).disabled])).toEqual([["dir-romashka/pick", true], ["dir-romashka/inn", undefined]]);
    expect(contextRowItems(s, dirScene(s), placeIn(s))).toEqual([{ kind: "note", text: "Внутри прокрутки нет зон: нарисуйте зону строки в рамке элемента" }]);
  });

  it("реакции строки — событие вкладки «Реакции»: ключ, заголовок, правка, опустевшая строка уходит", () => {
    const { s, device } = setup();
    const own = setRowOverride(s, device, DIR_SCENE, MENU, "dir-romashka", "pick", { branches: [{ effects: [{ goto: "form" }] }] })!;
    const ev = { place: MENU, item: "pick", row: "dir-romashka" };
    expect(eventOf(eventKey(ev))).toEqual(ev);
    expect(eventTitle(own, dirScene(own), ev)).toBe("Пункт «Выбрать» у строки «ООО «Ромашка»»");
    expect(reactionsOfEvent(dirScene(own), ev, own)).toEqual({ branches: [{ effects: [{ goto: "form" }] }] });
    const cleared = withEvent(own, { device, scene: DIR_SCENE, event: ev }, () => ({}))!;
    expect(placeIn(cleared).rows).toBeUndefined();
    expect(removeRow(own, device, DIR_SCENE, MENU, "dir-romashka")).not.toBeNull();
    expect(placeIn(removeRow(own, device, DIR_SCENE, MENU, "dir-romashka")!).rows).toBeUndefined();
  });

  it("убранный пункт уходит из строк; копия сцены переносит строку на свою зону", () => {
    const { s, device } = setup();
    const own = setRowOverride(s, device, DIR_SCENE, MENU, "dir-romashka", "pick", { otherwise: [] })!;
    expect(placeIn(removeMenuItem(own, MENU, "pick")!).rows).toBeUndefined();
    const dup = duplicateScene(own, device, DIR_SCENE)!;
    const copy = dup.scenario.variants[0].scenes.find((x) => x.id === dup.created)!;
    const zone = copy.zones!.find((z) => z.title === "ООО «Ромашка»")!;
    expect(zone.id).not.toBe("dir-romashka");
    expect(Object.keys(placeOf(copy, MENU)!.rows ?? {})).toEqual([zone.id]);
  });
});
