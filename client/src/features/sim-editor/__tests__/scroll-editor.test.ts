/**
 * @module features/sim-editor/__tests__/scroll-editor
 * @description Step 10, task 6 of `docs/plans/PLAN_sim_scroll.md`: the edit commands on scrolling elements and the
 * zones inside them (cards 18.1–18.4) and the staged document of the canvas, on which a gesture works with the zones of
 * a panorama where the frame shows them.
 */
import { describe, it, expect } from "vitest";
import type { Scenario, Scene, Zone } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { addZone, boundTo, copyObjects, deleteObjects, duplicateObjects, moveObjects, pasteObjects, remapRefs, setFrame } from "../document/objects";
import {
  addScrollElement, axisChangeable, longAxis, longFrame, placeZoneIn, scrollElementWithNew, setScrollAxis, setScrollStart,
  setTiles, stitchedWithNew, tileSpans, wholeRange, zonesIn,
} from "../document/scroll-objects";
import {
  dragThumb, positionText, revealIn, runStaged, scrollersOf, scrollView, stagedDoc, thumbOf, viewKey,
} from "../canvas/scroll-stage";
import { dragDocument } from "../canvas/gesture";
import { isScrolling, isShortScroll } from "@shared/sim/scroll";
import { buildTree, rowOf } from "../tree/tree-model";
import { replacedPanoramaText } from "../media/replace";

const D = "monitor-wuxga";
const S1 = "scene-1";
const S2 = "scene-2";

/** Two scenes; two tiles of a list 884 × 3840 and 884 × 480 in the gallery, and an image of 960 × 288. */
function base(): Scenario {
  const s0 = emptyScenario({ title: "Сценарий", task: "Задание" });
  const s = loadScreenshots(s0, D, [
    { title: "Справочник", file: "/f/1", w: 1920, h: 1200 },
    { title: "Карточка", file: "/f/2", w: 1920, h: 1200 },
  ], {}).scenario;
  return {
    ...s,
    media: [
      ...s.media,
      { id: "t1", title: "Строки · 1", file: "/f/t1", w: 884, h: 3840 },
      { id: "t2", title: "Строки · 2", file: "/f/t2", w: 884, h: 480 },
      { id: "list", title: "list", file: "/f/l", w: 960, h: 288 },
    ],
  };
}

const scene = (s: Scenario, id = S1): Scene => s.variants[0].scenes.find((x) => x.id === id)!;
const zone = (s: Scenario, id: string, sc = S1): Zone => scene(s, sc).zones!.find((z) => z.id === id)!;

/** The list `el-1` (frame 518, 444, 884 × 432) with the zone `zone-1` inside at panorama y 2232. */
function withList(): Scenario {
  let s = addScrollElement(base(), D, S1, ["t1", "t2"], { x: 518, y: 444, w: 884, h: 432 }, "y")!.scenario;
  s = addZone(s, D, S1, { shape: "rect", x: 0, y: 2232, w: 884, h: 72 })!.scenario;
  return withZoneIn(s);
}

/** Puts `zone-1` into `el-1` as stored: panorama pixels as given. */
function withZoneIn(s: Scenario): Scenario {
  const x = scene(s);
  x.zones = x.zones!.map((z) => (z.id === "zone-1" ? { ...z, x: 0, y: 2232, in: "el-1" } : z));
  return s;
}

describe("прокручиваемый элемент: команды (карточки 18.1–18.3)", () => {
  it("новый элемент из плиток: рамка, ось, плитки по порядку", () => {
    const r = addScrollElement(base(), D, S1, ["t1", "t2"], { x: 518.4, y: 444, w: 884, h: 432 }, "y")!;
    expect(r.created).toEqual([{ kind: "element", id: "el-1" }]);
    expect(scene(r.scenario).elements![1]).toEqual({ id: "el-1", scroll: "y", tiles: ["t1", "t2"], x: 518, y: 444, w: 884, h: 432 });
    expect(addScrollElement(base(), D, S1, ["nope"], { x: 0, y: 0, w: 10, h: 10 }, "y")).toBeNull();
  });
  it("вставка с нарезкой — одна правка: плитки в галерее и элемент", () => {
    const r = scrollElementWithNew(base(), D, S1, [
      { title: "Длинный · 1", file: "/u/1", w: 884, h: 3840 }, { title: "Длинный · 2", file: "/u/2", w: 884, h: 480 },
    ], { x: 518, y: 444, w: 884, h: 756 }, "y")!;
    const el = scene(r.scenario).elements![1];
    expect(el.tiles).toHaveLength(2);
    expect(el.tiles!.map((t) => r.scenario.media.find((m) => m.id === t)!.title)).toEqual(["Длинный · 1", "Длинный · 2"]);
  });
  it("«Прокрутка: По вертикали» у обычного элемента: изображение — единственная плитка, рамка прежняя", () => {
    let s = base();
    scene(s).elements!.push({ id: "list", media: "list", x: 480, y: 300 });
    s = setScrollAxis(s, D, S1, "list", "y")!;
    expect(scene(s).elements![1]).toEqual({ id: "list", scroll: "y", tiles: ["list"], x: 480, y: 300, w: 960, h: 288 });
    expect(axisChangeable(scene(s).elements![1])).toBe(true);
    s = setScrollAxis(s, D, S1, "list", "x")!;
    expect(scene(s).elements![1].scroll).toBe("x");
  });
  it("прокручивать нечего: одна плитка не длиннее рамки — в дереве миниатюра, а не знак прокрутки (карточка 18.3)", () => {
    let s = base();
    scene(s).elements!.push({ id: "list", media: "list", x: 480, y: 300 });
    s = setScrollAxis(s, D, S1, "list", "y")!;
    const lib = new Map(s.media.map((m) => [m.id, m]));
    expect(isShortScroll(scene(s).elements![1], lib)).toBe(true);
    const row = (x: Scenario) => rowOf(buildTree(x), { kind: "element", device: D, scene: S1, element: "list" })!;
    expect(row(s)).toMatchObject({ thumb: "/f/l" });
    expect(row(s).icon).toBeUndefined();
    // A frame shorter than the image: now there is something to scroll.
    const longer = setFrame(s, D, S1, { kind: "element", id: "list" }, { x: 480, y: 300, w: 960, h: 144 })!;
    expect(isShortScroll(scene(longer).elements![1], lib)).toBe(false);
    expect(row(longer).icon).toBe("arrow-down-up");
    // A panorama of several tiles is never shown as a plain element.
    expect(isShortScroll(scene(withList()).elements![1], lib)).toBe(false);
  });
  it("ось панорамы из нескольких плиток не меняется", () => {
    const s = withList();
    expect(axisChangeable(scene(s).elements![1])).toBe(false);
    expect(setScrollAxis(s, D, S1, "el-1", "x")).toBeNull();
  });
  it("«Прокрутка: Нет» — обычный элемент с первой плиткой, зоны внутри — зоны сцены у положения при первом показе", () => {
    let s = withList();
    s = setScrollStart(s, D, S1, "el-1", 1872)!;
    const out = setScrollAxis(s, D, S1, "el-1", null)!;
    expect(scene(out).elements![1]).toEqual({ id: "el-1", media: "t1", x: 518, y: 444 });
    expect(zone(out, "zone-1")).toMatchObject({ x: 518, y: 444 + 2232 - 1872 });
    expect(zone(out, "zone-1").in).toBeUndefined();
  });
  it("положение при первом показе: 0 не хранится, дробное округляется", () => {
    let s = withList();
    s = setScrollStart(s, D, S1, "el-1", 40.4)!;
    expect(scene(s).elements![1].start).toBe(40);
    expect(setScrollStart(s, D, S1, "el-1", 40)).toBeNull();
    s = setScrollStart(s, D, S1, "el-1", 0)!;
    expect("start" in scene(s).elements![1]).toBe(false);
  });
  it("длинное изображение: ось по большему превышению, рамка до края сцены, плитки по 3840", () => {
    expect(longAxis({ w: 884, h: 4320 }, { w: 1920, h: 1200 })).toBe("y");
    expect(longAxis({ w: 4000, h: 1300 }, { w: 1920, h: 1200 })).toBe("x");
    expect(longAxis({ w: 800, h: 600 }, { w: 1920, h: 1200 })).toBeNull();
    expect(longFrame({ w: 884, h: 4320 }, { w: 1920, h: 1200 }, [518, 445], "y")).toEqual({ x: 518, y: 445, w: 884, h: 755 });
    expect(tileSpans(4320, 3840)).toEqual([{ from: 0, length: 3840 }, { from: 3840, length: 480 }]);
    expect(tileSpans(3840, 3840)).toEqual([{ from: 0, length: 3840 }]);
  });
});

describe("рамка вставленного длинного изображения (карточка 18.1, сверка со стендом)", () => {
  const scr = { w: 1920, h: 1200 };
  it("поперёк оси — размер изображения: у правого края рамка сдвигается внутрь сцены", () => {
    expect(longFrame({ w: 884, h: 4320 }, scr, [1500, 445], "y")).toEqual({ x: 1036, y: 445, w: 884, h: 755 });
  });
  it("вдоль оси не короче четверти сцены: брошенное ниже сцены начинается выше", () => {
    expect(longFrame({ w: 884, h: 4320 }, scr, [518, 1400], "y")).toEqual({ x: 518, y: 900, w: 884, h: 300 });
    expect(longFrame({ w: 884, h: 4320 }, scr, [-40, 1150], "y")).toEqual({ x: 0, y: 900, w: 884, h: 300 });
  });
  it("изображение шире сцены — рамка во всю ширину сцены", () => {
    expect(longFrame({ w: 2400, h: 5000 }, scr, [300, 200], "y")).toEqual({ x: 0, y: 200, w: 1920, h: 1000 });
  });
  it("горизонтальная лента у правого нижнего угла", () => {
    expect(longFrame({ w: 5000, h: 300 }, scr, [1800, 1100], "x")).toEqual({ x: 1440, y: 900, w: 480, h: 300 });
  });
});

describe("«Заменить панораму»: рамка поперёк оси — по новой панораме (карточка 18.2, сверка со стендом)", () => {
  it("рамка 884 px, новая панорама 883 px — рамка 883 px, длина, положение и зоны внутри прежние", () => {
    let s = withList();
    s = { ...s, media: [...s.media, { id: "n1", title: "Новые строки", file: "/f/n1", w: 883, h: 3840 }] };
    s = setScrollStart(s, D, S1, "el-1", 1872)!;
    const out = setTiles(s, D, S1, "el-1", ["n1"])!;
    expect(scene(out).elements![1]).toMatchObject({ tiles: ["n1"], x: 518, y: 444, w: 883, h: 432, start: 1872 });
    expect(zone(out, "zone-1")).toMatchObject({ x: 0, y: 2232, in: "el-1" });
  });
  it("шире прежней рамки у правого края — рамка сдвигается внутрь сцены", () => {
    const s = addScrollElement(base(), D, S1, ["list"], { x: 1300, y: 100, w: 620, h: 600 }, "y")!.scenario;
    const out = setTiles(s, D, S1, "el-1", ["t1", "t2"])!;
    expect(scene(out).elements![1]).toMatchObject({ x: 1036, y: 100, w: 884, h: 600 });
    expect(replacedPanoramaText(out, D, S1, "el-1")).toBe("Элемент «el-1» сцены «Карточка» — «Строки · 1», плиток 2; рамка 884 × 600");
  });
  it("горизонтальная панорама: подгоняется высота рамки", () => {
    let s = addScrollElement(base(), D, S1, ["list"], { x: 100, y: 1000, w: 600, h: 288 }, "x")!.scenario;
    s = { ...s, media: [...s.media, { id: "wide", title: "Лента", file: "/f/w", w: 3000, h: 320 }] };
    const out = setTiles(s, D, S1, "el-1", ["wide"])!;
    expect(scene(out).elements![1]).toMatchObject({ x: 100, y: 880, w: 600, h: 320 });
  });
});

describe("склейка: результат в сценарии (карточка 18.7)", () => {
  const tiles = [{ title: "Склейка · 1", file: "/u/s1", w: 884, h: 3840 }, { title: "Склейка · 2", file: "/u/s2", w: 884, h: 480 }];
  const frame = { x: 500, y: 300, w: 884, h: 756 };
  it("из прокручиваемого элемента: новые плитки и рамка из найденной области, зоны внутри остаются", () => {
    const s0 = withList();
    const r = stitchedWithNew({ ...s0, mediaFolders: [{ id: "folder-1", title: "Справочник" }] }, D, S1, "el-1", tiles, frame, "y", "folder-1")!;
    const el = scene(r.scenario).elements![1];
    expect(el).toMatchObject({ id: "el-1", scroll: "y", ...frame });
    expect(el.tiles!.map((t) => r.scenario.media.find((m) => m.id === t)!.folder)).toEqual(["folder-1", "folder-1"]);
    expect(zone(r.scenario, "zone-1").in).toBe("el-1");
    expect(r.created).toEqual([{ kind: "element", id: "el-1" }]);
  });
  it("из обычного элемента: изображение заменяется панорамой, положение при первом показе сбрасывается", () => {
    let s = base();
    scene(s).elements!.push({ id: "list", media: "list", x: 480, y: 300 });
    s = stitchedWithNew(s, D, S1, "list", tiles, frame, "y")!.scenario;
    const el = scene(s).elements![1];
    expect(el.media).toBeUndefined();
    expect(el).toMatchObject({ id: "list", scroll: "y", ...frame });
    expect(el.tiles).toHaveLength(2);
  });
  it("из «Вставки»: новый элемент; на сцене без скриншота — и скриншот сцены под ним", () => {
    const r = stitchedWithNew(base(), D, S1, null, tiles, frame, "y")!;
    expect(scene(r.scenario).elements).toHaveLength(2);
    expect(r.created).toEqual([{ kind: "element", id: "el-1" }]);
    let s = base();
    scene(s).elements = [];
    const shot = { title: "Экран", file: "/u/shot", w: 1920, h: 1200 };
    const e = stitchedWithNew(s, D, S1, null, tiles, frame, "y", undefined, shot)!;
    const els = scene(e.scenario).elements!;
    expect(els.map((x) => x.scroll ?? "shot")).toEqual(["shot", "y"]);
    expect(els[0]).toMatchObject({ x: 0, y: 0 });
    expect(e.scenario.media.find((m) => m.id === els[0].media)!.title).toBe("Экран");
  });
  it("неизвестный элемент — команда не применяется", () => {
    expect(stitchedWithNew(base(), D, S1, "nope", tiles, frame, "y")).toBeNull();
  });
});

describe("зона внутри прокрутки (карточка 18.4)", () => {
  it("«Лежит в элементе»: в панораму — координаты панорамы при показанном положении, на сцену — обратно", () => {
    let s = addScrollElement(base(), D, S1, ["t1", "t2"], { x: 518, y: 444, w: 884, h: 432 }, "y")!.scenario;
    s = addZone(s, D, S1, { shape: "rect", x: 518, y: 500, w: 884, h: 72 })!.scenario;
    s = placeZoneIn(s, D, S1, "zone-1", "el-1", { "el-1": 1872 })!;
    expect(zone(s, "zone-1")).toMatchObject({ x: 0, y: 500 - 444 + 1872, in: "el-1" });
    expect(placeZoneIn(s, D, S1, "zone-1", "el-1")).toBeNull();
    const out = placeZoneIn(s, D, S1, "zone-1", undefined, { "el-1": 1872 })!;
    expect(zone(out, "zone-1")).toMatchObject({ x: 518, y: 500 });
    expect(zone(out, "zone-1").in).toBeUndefined();
  });
  it("зона внутри идёт с элементом: в списке связанного, удаляется с ним, ссылки переименования следуют", () => {
    const s = withList();
    expect(boundTo(scene(s), "el-1").zones.map((z) => z.id)).toEqual(["zone-1"]);
    expect(zonesIn(scene(s), "el-1").map((z) => z.id)).toEqual(["zone-1"]);
    const d = deleteObjects(s, D, S1, [{ kind: "element", id: "el-1" }])!;
    expect(scene(d).zones).toEqual([]);
    expect(remapRefs({ in: "el-1" }, new Map(), new Map([["el-1", "rows"]])).value).toEqual({ in: "rows" });
  });
  it("перемещение рамки не сдвигает зоны в панораме", () => {
    const s = moveObjects(withList(), D, S1, [{ kind: "element", id: "el-1" }], 10, 20)!;
    expect(scene(s).elements![1]).toMatchObject({ x: 528, y: 464 });
    expect(zone(s, "zone-1")).toMatchObject({ x: 0, y: 2232 });
  });
  it("дубль элемента со своей зоной: зона в той же точке панорамы копии; зона без элемента — в ту же панораму", () => {
    const s = withList();
    const a = duplicateObjects(s, D, S1, [{ kind: "element", id: "el-1" }, { kind: "zone", id: "zone-1" }])!;
    const copy = a.created.find((c) => c.kind === "zone")!;
    const el = a.created.find((c) => c.kind === "element")!;
    expect(zone(a.scenario, copy.id)).toMatchObject({ x: 0, y: 2232, in: el.id });
    const b = duplicateObjects(s, D, S1, [{ kind: "zone", id: "zone-1" }])!;
    expect(zone(b.scenario, b.created[0].id)).toMatchObject({ x: 10, y: 2242, in: "el-1" });
  });
  it("зона панорамы на сцену без такого элемента ложится, где панорама стояла при первом показе", () => {
    const s = setScrollStart(withList(), D, S1, "el-1", 1872)!;
    const clip = copyObjects(scene(s), [{ kind: "zone", id: "zone-1" }])!;
    const r = pasteObjects(s, D, S2, clip, 0)!;
    const z = zone(r.scenario, r.created[0].id, S2);
    expect(z).toMatchObject({ x: 518, y: 444 + 2232 - 1872 });
    expect(z.in).toBeUndefined();
  });
  it("положения, при которых зона видна целиком", () => {
    const s = withList();
    const el = scene(s).elements![1];
    if (!isScrolling(el)) throw new Error("not scrolling");
    expect(wholeRange(zone(s, "zone-1"), el, 3888)).toEqual([2232 + 72 - 432, 2232]);
  });
});

describe("холст: прокрутка — вид, а не данные (карточки 18.2, 18.4)", () => {
  it("положение по умолчанию — start, вид его меняет в пределах панорамы", () => {
    const s = setScrollStart(withList(), D, S1, "el-1", 100)!;
    const sc = scrollersOf(s, scene(s), {}).get("el-1")!;
    expect([sc.pos, sc.max]).toEqual([100, 3888]);
    expect(positionText(sc)).toBe("100 из 3888 px");
    const v = scrollView({}, S1, sc, 99999);
    expect(v[viewKey(S1, "el-1")]).toBe(3888);
    expect(scrollersOf(s, scene(s), v).get("el-1")!.pos).toBe(3888);
  });
  it("зона внутри на холсте — там, где её ставит рамка; документ не меняется", () => {
    const s = withList();
    const { doc } = stagedDoc(s, D, S1, { [viewKey(S1, "el-1")]: 1872 });
    expect(zone(doc, "zone-1")).toMatchObject({ x: 518, y: 444 + 2232 - 1872 });
    expect(zone(s, "zone-1")).toMatchObject({ x: 0, y: 2232 });
  });
  it("перетаскивание зоны на холсте двигает её в панораме", () => {
    const s = withList();
    const view = { [viewKey(S1, "el-1")]: 1872 };
    const out = runStaged(s, D, S1, view, (d) => dragDocument({ kind: "move", refs: [{ kind: "zone", id: "zone-1" }], start: [600, 820] }, d, D, S1, [600, 830], false))!;
    expect(zone(out, "zone-1")).toMatchObject({ x: 0, y: 2242, in: "el-1" });
  });
  it("перетаскивание рамки на холсте: зона в панораме остаётся", () => {
    const s = withList();
    const view = { [viewKey(S1, "el-1")]: 1872 };
    const out = runStaged(s, D, S1, view, (d) => dragDocument({ kind: "move", refs: [{ kind: "element", id: "el-1" }], start: [600, 500] }, d, D, S1, [650, 500], false))!;
    expect(scene(out).elements![1].x).toBe(568);
    expect(zone(out, "zone-1")).toMatchObject({ x: 0, y: 2232 });
  });
  it("зона, нарисованная внутри рамки, сразу ложится в прокрутку", () => {
    const s = withList();
    const view = { [viewKey(S1, "el-1")]: 1872 };
    const out = runStaged(s, D, S1, view, (d) => dragDocument({ kind: "draw", shape: "rect", start: [518, 516] }, d, D, S1, [1402, 588], false), true)!;
    const z = scene(out).zones!.find((x) => x.id !== "zone-1")!;
    expect(z).toMatchObject({ x: 0, y: 516 - 444 + 1872, w: 884, h: 72, in: "el-1" });
    const outside = runStaged(s, D, S1, view, (d) => dragDocument({ kind: "draw", shape: "rect", start: [10, 10] }, d, D, S1, [60, 60], false), true)!;
    expect(scene(outside).zones!.find((x) => x.id !== "zone-1")!.in).toBeUndefined();
  });
  it("клик по зоне в дереве докручивает рамку до неё; полоса — доли дорожки", () => {
    const s = withList();
    const sc = scrollersOf(s, scene(s), {}).get("el-1")!;
    const v = revealIn({}, S1, zone(s, "zone-1"), sc);
    expect(v[viewKey(S1, "el-1")]).toBe(2232 + 72 - 432);
    const t = thumbOf(sc);
    expect(t.from).toBe(0);
    expect(t.size).toBeCloseTo(432 / 4320);
    expect(dragThumb(sc, 0, 1 - t.size)).toBe(3888);
  });
});
