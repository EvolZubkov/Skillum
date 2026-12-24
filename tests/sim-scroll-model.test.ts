/**
 * @module tests/sim-scroll-model
 * @description The model of scrolling elements (step 10, PLAN_sim_scroll.md, task 1; exchange-format.md, section 5.2;
 * editor-screens.md, card 18.11): the shape the schema allows, the panorama geometry of `shared/sim/scroll`, and the
 * model checks — tiles of one cross size equal to the frame, the start within the panorama, zones `in` a scrolling
 * element and within its panorama, nothing but zones inside a scroll, and the warning of a panorama not longer than
 * its frame.
 */
import { describe, expect, it } from "vitest";
import { validateScenario } from "@shared/sim/validate";
import type { Scenario, SceneElement } from "@shared/sim/contract";
import { clampScroll, elementMediaIds, elementUses, isScrolling, maxScroll, panoramaOf } from "@shared/sim/scroll";
import { archiveFilesOf } from "./helpers/sim-example";
import { dirScene, FRAME, ROWS, withScrollList } from "./helpers/sim-scroll";

const check = (s: Scenario) => validateScenario(s, { mode: "archive", files: archiveFilesOf(s) });
const errorsOf = (mutate: (s: Scenario) => void) => check(withScrollList(mutate)).errors;
const warningsOf = (mutate: (s: Scenario) => void) => check(withScrollList(mutate)).warnings;
const has = (list: string[], part: string) => expect(list.some((e) => e.includes(part)), `${part}\n${list.join("\n")}`).toBe(true);
const rows = (s: Scenario) => dirScene(s).elements!.find((e) => e.id === ROWS)!;
const zone = (s: Scenario, id: string) => dirScene(s).zones!.find((z) => z.id === id)!;
/** The scene of the list as the messages of scrolling name it (card 18.11). */
const ON = `на сцене «${dirScene(withScrollList()).title?.trim() || dirScene(withScrollList()).id}»`;

describe("прокрутка: геометрия панорамы", () => {
  it("плитки встают одна за другой по оси, поперёк — ширина первой", () => {
    const s = withScrollList();
    const el = rows(s);
    expect(isScrolling(el)).toBe(true);
    if (!isScrolling(el)) return;
    const pano = panoramaOf(el, new Map(s.media.map((m) => [m.id, m])))!;
    expect({ w: pano.w, h: pano.h }).toEqual({ w: 883, h: 4320 });
    expect(pano.tiles.map((t) => t.offset)).toEqual([0, 3840]);
    expect(maxScroll(el, pano)).toBe(4320 - FRAME.h);
    expect(clampScroll(-5, 100)).toBe(0);
    expect(clampScroll(100.4, 100)).toBe(100);
    expect(clampScroll(41.6, 100)).toBe(42);
  });

  it("горизонтальная панорама: длина — по ширине", () => {
    const el = { id: "h", scroll: "x", tiles: ["a", "b"], x: 0, y: 0, w: 300, h: 100 } as const satisfies SceneElement;
    const media = new Map([["a", { id: "a", title: "a", file: "media/a.png", w: 400, h: 100 }], ["b", { id: "b", title: "b", file: "media/b.png", w: 200, h: 100 }]]);
    const pano = panoramaOf(el, media)!;
    expect({ w: pano.w, h: pano.h }).toEqual({ w: 600, h: 100 });
    expect(maxScroll(el, pano)).toBe(300);
    expect(panoramaOf({ ...el, tiles: ["a", "zzz"] }, media)).toBeNull();
  });

  it("изображения элемента: media или плитки", () => {
    const plain: SceneElement = { id: "p", media: "home", x: 0, y: 0 };
    expect(elementMediaIds(plain)).toEqual(["home"]);
    expect(isScrolling(plain)).toBe(false);
    const el = rows(withScrollList());
    expect(elementMediaIds(el)).toEqual(["dir-rows_01", "dir-rows_02"]);
    expect(elementUses(el, "dir-rows_02")).toBe(true);
    expect(elementUses(el, "home")).toBe(false);
  });
});

describe("прокрутка: форма в схеме", () => {
  it("список с прокруткой проходит проверку без ошибок и предупреждений прокрутки", () => {
    const r = check(withScrollList());
    expect(r.errors).toEqual([]);
    expect(r.warnings.filter((w) => w.includes(ROWS) || w.includes("панорам"))).toEqual([]);
  });

  it("у прокручиваемого элемента нет media, у обычного — tiles и start; рамка обязательна", () => {
    const rule = "у прокручиваемого элемента (scroll) — плитки tiles и рамка w, h вместо media";
    has(errorsOf((s) => { rows(s).media = "home"; }), rule);
    has(errorsOf((s) => { delete rows(s).w; }), rule);
    has(errorsOf((s) => { delete rows(s).tiles; }), rule);
    has(errorsOf((s) => { const bg = dirScene(s).elements![0]; bg.tiles = ["home"]; }), rule);
    has(errorsOf((s) => { const bg = dirScene(s).elements![0]; bg.start = 10; }), rule);
    has(errorsOf((s) => { rows(s).tiles = []; }), "tiles");
    has(errorsOf((s) => { (rows(s) as { scroll: string }).scroll = "z"; }), "scroll");
  });

  it("у зоны либо in, либо element", () => {
    has(errorsOf((s) => { zone(s, "dir-romashka").element = "dialog"; }), "у зоны либо in (зона в прокрутке), либо element — не оба");
  });
});

describe("прокрутка: проверки модели (карточка 18.11)", () => {
  it("плитки нет в библиотеке", () => {
    has(errorsOf((s) => { rows(s).tiles!.push("zzz"); }), `Элемент «${ROWS}» ${ON}: плитки «zzz» нет в библиотеке`);
  });

  it("плитка другой ширины и рамка не по ширине панорамы", () => {
    has(errorsOf((s) => { s.media.find((m) => m.id === "dir-rows_02")!.w = 880; }), "плитка 2 шириной 880 px — у всех плиток панорамы одна ширина, 883 px");
    has(errorsOf((s) => { rows(s).w = 800; }), "рамка шириной 800 px, панорама — 883 px");
  });

  it("рамка за пределами сцены", () => {
    has(errorsOf((s) => { rows(s).y = 900; }), `Элемент «${ROWS}» ${ON} выходит за пределы сцены`);
  });

  it("положение при первом показе за концом панорамы", () => {
    has(errorsOf((s) => { rows(s).start = 4000; }), "положение при первом показе 4000 px за концом панорамы — не дальше 3888 px");
    expect(errorsOf((s) => { rows(s).start = 3888; })).toEqual([]);
  });

  it("панорама не длиннее рамки — предупреждение", () => {
    has(warningsOf((s) => { rows(s).tiles = ["dir-rows_02"]; rows(s).h = 480; }), `Элемент «${ROWS}» ${ON}: изображение не длиннее рамки — прокручивать нечего`);
  });

  it("зона с in: элемента нет, элемент не прокручивается, зона за краем панорамы", () => {
    has(errorsOf((s) => { zone(s, "dir-trade").in = "nope"; }), `Зона «ООО «Ромашка-Трейд»» ${ON}: элемента «nope» на этой сцене нет`);
    has(errorsOf((s) => { zone(s, "dir-trade").in = "dialog"; }), "элемент «dialog» не прокручивается");
    has(errorsOf((s) => { zone(s, "dir-trade").y = 4296; }), `Зона «ООО «Ромашка-Трейд»» ${ON} выходит за край панорамы «${ROWS}»: панорама 883 × 4320, зона до y 4368`);
  });

  it("зона в прокрутке может лежать за пределами сцены, но в пределах панорамы", () => {
    expect(errorsOf((s) => { zone(s, "dir-trade").y = 4248; })).toEqual([]);
  });

  it("неподвижная зона поверх списка — предупреждение: центр зоны в рамке, зона не в прокрутке", () => {
    const pick = { id: "dir-pick", title: "Выбрать строку", x: 518, y: 588, w: 883, h: 72 };
    const text = `Зона «Выбрать строку» ${ON} лежит на прокручиваемом элементе «${ROWS}», но не внутри него: список под ней прокрутится, а зона останется на месте`;
    has(warningsOf((s) => { dirScene(s).zones!.push({ ...pick }); }), text);
    // Bound to the list itself it still stands still.
    has(warningsOf((s) => { dirScene(s).zones!.push({ ...pick, element: ROWS }); }), text);
    // A zone that only touches the frame with its edge — a button of the panel beside the list — says nothing.
    expect(warningsOf((s) => { dirScene(s).zones!.push({ ...pick, y: FRAME.y - 60 }); }).filter((w) => w.includes("Выбрать строку"))).toEqual([]);
    // A zone of an element drawn over the list — a popup — belongs to the popup, not to the list.
    expect(warningsOf((s) => {
      const sc = dirScene(s);
      sc.elements!.push({ id: "popup", media: "save-error", x: 518, y: 560, w: 883, h: 120 });
      sc.zones!.push({ ...pick, element: "popup" });
    }).filter((w) => w.includes("Выбрать строку"))).toEqual([]);
    // A hidden list is still the list: it shows up later and the zone stays where it was.
    has(warningsOf((s) => { rows(s).hidden = true; dirScene(s).zones!.push({ ...pick }); }), text);
  });

  it("элемент, которому прокручивать нечего, неподвижные зоны на нём не задевает (сверка со стендом)", () => {
    // «По вертикали» on the full-screen dialog: its image is not longer than the frame, so only that is reported.
    const warnings = warningsOf((s) => {
      const sc = dirScene(s);
      const i = sc.elements!.findIndex((e) => e.id === "dialog");
      const d = sc.elements![i];
      const m = s.media.find((x) => x.id === d.media)!;
      sc.elements![i] = { id: "dialog", scroll: "y", tiles: [m.id], x: d.x, y: d.y, w: m.w, h: m.h };
    });
    has(warnings, `Элемент «dialog» ${ON}: изображение не длиннее рамки — прокручивать нечего`);
    expect(warnings.filter((w) => w.includes("лежит на прокручиваемом элементе «dialog»"))).toEqual([]);
  });

  it("внутри прокрутки бывают только зоны: место поля с элементом-прокруткой", () => {
    has(errorsOf((s) => { dirScene(s).fields![0].element = ROWS; }), `${ON} лежит в прокручиваемом элементе «${ROWS}»: внутри прокрутки бывают только зоны`);
  });
});
