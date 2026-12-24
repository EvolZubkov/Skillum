/**
 * @module features/sim-editor/__tests__/fragment
 * @description Plan Э9, tasks 2, 3 and 5: the cut of a fragment — the shapes, the transparent colour with the tolerance
 * and the fill from the edges (decision 42, cards 12.13, 12.15); the frame and the polygon (decisions Э9-3, Э9-10); the
 * source and the slot of every entry, and the new image placed as one edit with the picture staying where it was on the
 * scene (decision Э9-7, question 1; cards 12.14, 12.15).
 */
import { describe, it, expect } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { exampleFull } from "../../../../../tests/helpers/sim-example";
import { sceneOf } from "../document/objects";
import { setScrollAxis } from "../document/scroll-objects";
import { cropPixels, cutFragment, insidePolygon, keyOut, shapeMask, type Pixels } from "../fragment/cut";
import {
  canClose, clampFrame, fitPolygon, initialFrame, insertVertex, moveFrame, moveVertex, nudgeFrame, polygonBox, rectPolygon, removeVertex,
  resizeFrame,
} from "../fragment/frame";
import { fragmentSource, markFrame, markSizeLine, MARK_ZOOM, placeFragment, setMarkImage } from "../fragment/target";
import { fragmentNameError, fragmentZoomStep } from "../fragment/fragment-dialog";

const D = "monitor-wuxga";

/**
 * Pixels of one colour.
 *
 * @param w - The width.
 * @param h - The height.
 * @param rgb - The colour.
 * @returns The pixels.
 */
function solid(w: number, h: number, rgb: [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let k = 0; k < w * h; k++) data.set([...rgb, 255], k * 4);
  return { data, width: w, height: h };
}

/** Paints one pixel. */
function paint(px: Pixels, x: number, y: number, rgb: [number, number, number]) {
  px.data.set([...rgb, 255], (y * px.width + x) * 4);
}

/** The alpha of a pixel. */
const alpha = (px: Pixels, x: number, y: number) => px.data[(y * px.width + x) * 4 + 3];

const WHITE: [number, number, number] = [255, 255, 255];
const BLUE: [number, number, number] = [47, 111, 237];

describe("вырезка: формы", () => {
  it("прямоугольник — все пиксели рамки непрозрачны и взяты из источника", () => {
    const src = solid(10, 10, WHITE);
    paint(src, 3, 4, BLUE);
    const cut = cutFragment(src, { x: 2, y: 3, w: 4, h: 3 }, { kind: "rect" }, null);
    expect([cut.width, cut.height]).toEqual([4, 3]);
    expect(Array.from(cut.data.subarray((1 * 4 + 1) * 4, (1 * 4 + 1) * 4 + 4))).toEqual([...BLUE, 255]);
    expect(alpha(cut, 0, 0)).toBe(255);
  });

  it("эллипс — углы рамки прозрачны, середина нет", () => {
    const cut = cutFragment(solid(20, 20, WHITE), { x: 0, y: 0, w: 20, h: 20 }, { kind: "ellipse" }, null);
    expect(alpha(cut, 0, 0)).toBe(0);
    expect(alpha(cut, 19, 19)).toBe(0);
    expect(alpha(cut, 10, 10)).toBe(255);
    expect(alpha(cut, 10, 0)).toBe(255);
  });

  it("многоугольник в форме буквы Г — вне фигуры прозрачно (карточка 12.27)", () => {
    const pts = [[0, 0], [4, 0], [4, 4], [10, 4], [10, 10], [0, 10]] as const;
    const frame = polygonBox(pts);
    const cut = cutFragment(solid(12, 12, WHITE), frame, { kind: "polygon", points: pts }, null);
    expect([cut.width, cut.height]).toEqual([10, 10]);
    expect(alpha(cut, 8, 1)).toBe(0);
    expect(alpha(cut, 1, 1)).toBe(255);
    expect(alpha(cut, 8, 8)).toBe(255);
  });

  it("многоугольник меньше трёх вершин ничего не вырезает", () => {
    expect(Array.from(shapeMask({ kind: "polygon", points: [[0, 0], [5, 5]] }, { x: 0, y: 0, w: 5, h: 5 })).every((v) => v === 0)).toBe(true);
  });

  it("точка внутри многоугольника — по правилу чёт-нечет", () => {
    const sq = [[0, 0], [10, 0], [10, 10], [0, 10]] as const;
    expect(insidePolygon(sq, 5, 5)).toBe(true);
    expect(insidePolygon(sq, 15, 5)).toBe(false);
  });

  it("рамка за краем источника — вне источника прозрачно", () => {
    const cut = cropPixels(solid(4, 4, WHITE), { x: 2, y: 2, w: 4, h: 4 });
    expect(alpha(cut, 0, 0)).toBe(255);
    expect(alpha(cut, 3, 3)).toBe(0);
  });
});

describe("вырезка: прозрачный цвет", () => {
  // A white frame around a blue mark with a white dot inside it, as a radio button on a white form.
  const mark = () => {
    const src = solid(9, 9, WHITE);
    for (let y = 2; y <= 6; y++) for (let x = 2; x <= 6; x++) paint(src, x, y, BLUE);
    paint(src, 4, 4, WHITE);
    return src;
  };

  it("только фон, соединённый с краем, — белая точка внутри отметки остаётся (карточка 12.15)", () => {
    const cut = cutFragment(mark(), { x: 0, y: 0, w: 9, h: 9 }, { kind: "rect" }, { color: "#FFFFFF", tolerance: 12, edgeOnly: true });
    expect(alpha(cut, 0, 0)).toBe(0);
    expect(alpha(cut, 4, 4)).toBe(255);
    expect(alpha(cut, 3, 3)).toBe(255);
  });

  it("без переключателя прозрачен весь белый внутри формы", () => {
    const cut = cutFragment(mark(), { x: 0, y: 0, w: 9, h: 9 }, { kind: "rect" }, { color: "#FFFFFF", tolerance: 12, edgeOnly: false });
    expect(alpha(cut, 4, 4)).toBe(0);
    expect(alpha(cut, 3, 3)).toBe(255);
  });

  it("допуск: близкий цвет прозрачен, далёкий нет", () => {
    const src = solid(3, 1, [250, 250, 250]);
    paint(src, 2, 0, [200, 200, 200]);
    const px = cropPixels(src, { x: 0, y: 0, w: 3, h: 1 });
    expect(keyOut(px, new Uint8Array([1, 1, 1]), { color: "#FFFFFF", tolerance: 12, edgeOnly: false })).toBe(2);
    expect(alpha(px, 2, 0)).toBe(255);
  });

  it("заливка от краёв идёт от края фигуры, а не рамки: эллипс", () => {
    const cut = cutFragment(solid(10, 10, WHITE), { x: 0, y: 0, w: 10, h: 10 }, { kind: "ellipse" }, { color: "#FFFFFF", tolerance: 0, edgeOnly: true });
    expect(alpha(cut, 5, 5)).toBe(0);
  });

  it("цвет, который не читается, ничего не меняет", () => {
    const px = cropPixels(solid(2, 2, WHITE), { x: 0, y: 0, w: 2, h: 2 });
    expect(keyOut(px, new Uint8Array([1, 1, 1, 1]), { color: "white", tolerance: 12, edgeOnly: false })).toBe(0);
  });
});

describe("рамка вырезки", () => {
  const src = { w: 100, h: 80 };

  it("начальная рамка — половина источника посередине", () => {
    expect(initialFrame(src)).toEqual({ x: 25, y: 20, w: 50, h: 40 });
  });

  it("рамка не выходит за изображение", () => {
    expect(clampFrame({ x: -5, y: 70, w: 30, h: 30 }, src)).toEqual({ x: 0, y: 50, w: 30, h: 30 });
    expect(moveFrame({ x: 90, y: 0, w: 20, h: 10 }, 50, 0, src)).toEqual({ x: 80, y: 0, w: 20, h: 10 });
  });

  it("маркер тянет свою сторону; противоположная стоит, сторона не заходит за другую", () => {
    const r = { x: 10, y: 10, w: 20, h: 20 };
    expect(resizeFrame(r, "se", 5, 5, src)).toEqual({ x: 10, y: 10, w: 25, h: 25 });
    expect(resizeFrame(r, "nw", -15, 0, src)).toEqual({ x: 0, y: 10, w: 30, h: 20 });
    expect(resizeFrame(r, "e", -40, 0, src)).toEqual({ x: 10, y: 10, w: 1, h: 20 });
  });

  it("стрелки двигают на 1 px, с Shift — на 10 px", () => {
    const r = { x: 10, y: 10, w: 5, h: 5 };
    expect(nudgeFrame(r, "ArrowRight", false, src)).toEqual({ x: 11, y: 10, w: 5, h: 5 });
    expect(nudgeFrame(r, "ArrowUp", true, src)).toEqual({ x: 10, y: 0, w: 5, h: 5 });
    expect(nudgeFrame(r, "Enter", false, src)).toBeNull();
  });

  it("многоугольник по правилам зоны: замыкается с трёх вершин, вершины добавляются и убираются до трёх", () => {
    expect(canClose([[0, 0], [1, 1]])).toBe(false);
    const sq = rectPolygon({ x: 0, y: 0, w: 10, h: 10 });
    expect(sq).toHaveLength(4);
    const five = insertVertex(sq, 0);
    expect(five[1]).toEqual([5, 0]);
    expect(removeVertex(removeVertex(five, 1)!, 0)).toHaveLength(3);
    expect(removeVertex([[0, 0], [1, 0], [0, 1]], 0)).toBeNull();
    expect(moveVertex(sq, 2, [200, -5], src)[2]).toEqual([100, 0]);
  });

  it("поля X, Y, Ш, В двигают и растягивают всю фигуру", () => {
    const pts = [[0, 0], [10, 0], [10, 10], [0, 10]] as const;
    expect(fitPolygon(pts, { x: 5, y: 5, w: 20, h: 10 })).toEqual([[5, 5], [25, 5], [25, 15], [5, 15]]);
  });
});

describe("окно вырезки", () => {
  it("имя: пустое, запрещённые знаки, занятое в папке", () => {
    const s = exampleFull();
    const m = s.media[0];
    expect(fragmentNameError(s, m.folder, " ")).toBe("Введите имя");
    expect(fragmentNameError(s, m.folder, "a/b")).toMatch(/нельзя/);
    expect(fragmentNameError(s, m.folder, m.title)).toMatch(/уже есть/);
    expect(fragmentNameError(s, m.folder, "Новое окно")).toBeNull();
  });

  it("масштаб по шагам", () => {
    expect(fragmentZoomStep(100, 1)).toBe(150);
    expect(fragmentZoomStep(36, -1)).toBe(25);
    expect(fragmentZoomStep(800, 1)).toBe(800);
  });

  it("строка размера отметки (карточки 12.15, 12.28)", () => {
    expect(markSizeLine({ w: 28, h: 28 }, { w: 28, h: 28 }, "Почта")).toEqual({ text: "Как рамка отметки варианта «Почта»: 28 × 28", warn: false });
    expect(markSizeLine({ w: 36, h: 36 }, { w: 28, h: 28 })).toEqual({ text: "Рамка отметки 28 × 28: изображение будет сжато", warn: true });
    expect(markSizeLine({ w: 20, h: 20 }, { w: 28, h: 28 }).text).toMatch(/растянуто/);
  });
});

describe("откуда и куда (решения Э9-2, Э9-7, вопрос 1)", () => {
  const shot = { title: "Фрагмент", file: "/f/cut.png", w: 400, h: 300 };

  it("из галереи: источник — изображение, новое — в его папке, выделено", () => {
    const e = exampleFull();
    const s: Scenario = { ...e, mediaFolders: [{ id: "dir", title: "Справочник" }], media: e.media.map((m) => (m.id === "dir-dialog" ? { ...m, folder: "dir" } : m)) };
    const src = fragmentSource(s, { kind: "media", media: "dir-dialog" })!;
    expect(src.media.id).toBe("dir-dialog");
    expect(src.slot).toBeNull();
    expect(src.zoom).toBeNull();
    const r = placeFragment(s, { kind: "media", media: "dir-dialog" }, shot, { x: 480, y: 168, w: 400, h: 300 })!;
    const added = r.scenario.media.find((m) => m.id === r.media)!;
    expect(added).toMatchObject({ title: "Фрагмент", file: "/f/cut.png", folder: "dir" });
    expect(r.select).toEqual({ kind: "media", media: r.media });
    expect(r.scenario.media).toHaveLength(s.media.length + 1);
  });

  it("у элемента: вырезка в слоте, элемент сдвинут на смещение рамки и взял её размер", () => {
    const s = exampleFull();
    const t = { kind: "element", device: D, scene: "form-dir", element: "dialog" } as const;
    expect(fragmentSource(s, t)!.slot).toBe("изображение элемента «dialog»");
    const r = placeFragment(s, t, shot, { x: 480, y: 168, w: 400, h: 300 })!;
    const el = sceneOf(r.scenario, D, "form-dir")!.elements!.find((e) => e.id === "dialog")!;
    expect(el).toMatchObject({ media: r.media, x: 480, y: 168, w: 400, h: 300 });
    // The old image stays in the gallery.
    expect(r.scenario.media.some((m) => m.id === "dir-dialog")).toBe(true);
  });

  it("у элемента, которому нечего прокручивать: вырезка из единственной плитки, прокрутка остаётся (карточка 18.3)", () => {
    const s = setScrollAxis(exampleFull(), D, "form-dir", "dialog", "y")!;
    const t = { kind: "element", device: D, scene: "form-dir", element: "dialog" } as const;
    expect(fragmentSource(s, t)!.media.id).toBe("dir-dialog");
    const r = placeFragment(s, t, shot, { x: 480, y: 168, w: 400, h: 300 })!;
    const el = sceneOf(r.scenario, D, "form-dir")!.elements!.find((e) => e.id === "dialog")!;
    expect(el).toMatchObject({ scroll: "y", tiles: [r.media], x: 480, y: 168, w: 400, h: 300 });
    expect(el.media).toBeUndefined();
  });

  it("у элемента в масштабе: смещение и размер — в пикселях сцены", () => {
    const s = exampleFull();
    const t = { kind: "element", device: D, scene: "list-delete", element: "dialog" } as const;
    const scaled: Scenario = {
      ...s,
      variants: s.variants.map((v) => (v.id !== D ? v : {
        ...v,
        scenes: v.scenes.map((sc) => (sc.id !== "list-delete" ? sc : { ...sc, elements: sc.elements!.map((e) => (e.id === "dialog" ? { ...e, w: 364, h: 204 } : e)) })),
      })),
    };
    const r = placeFragment(scaled, t, { ...shot, w: 100, h: 50 }, { x: 100, y: 50, w: 100, h: 50 })!;
    expect(sceneOf(r.scenario, D, "list-delete")!.elements!.find((e) => e.id === "dialog")).toMatchObject({ x: 645, y: 385, w: 50, h: 25 });
  });

  it("у уровня меню: картинка сдвинута, рамки пунктов на месте", () => {
    const s = exampleFull();
    const place = () => sceneOf(s, D, "list")!.menus!.find((p) => p.menu === "main")!;
    const before = place().levels!.find((l) => l.item === "file")!;
    const t = { kind: "level", device: D, scene: "list", menu: "main", level: "file" } as const;
    expect(fragmentSource(s, t)!.media.id).toBe(before.media);
    const sub = s.menus!.flatMap((m) => m.items).find((it) => it.id === "file")!.submenu;
    const levelTitle = s.menus!.find((m) => m.id === sub)!.title;
    expect(fragmentSource(s, t)!.name).toBe(`${levelTitle} — уровень`);
    const r = placeFragment(s, t, { ...shot, w: 200, h: 100 }, { x: 10, y: 20, w: 200, h: 100 })!;
    const after = sceneOf(r.scenario, D, "list")!.menus!.find((p) => p.menu === "main")!.levels!.find((l) => l.item === "file")!;
    expect(after).toMatchObject({ media: r.media, x: before.x + 10, y: before.y + 20 });
    expect(after.items).toEqual(before.items);
  });

  it("у раскрытого списка: место списка сдвинуто, строки на месте", () => {
    const s = exampleFull();
    const p0 = sceneOf(s, D, "form")!.fields!.find((p) => p.field === "exec")!;
    const t = { kind: "list", device: D, scene: "form", field: "exec" } as const;
    const r = placeFragment(s, t, { ...shot, w: 300, h: 100 }, { x: 5, y: 6, w: 300, h: 100 })!;
    const p1 = sceneOf(r.scenario, D, "form")!.fields!.find((p) => p.field === "exec")!;
    expect(p1.list).toMatchObject({ media: r.media, x: p0.list!.x + 5, y: p0.list!.y + 6, w: 300, h: 100 });
    expect(p1.list!.rows).toEqual(p0.list!.rows);
  });

  it("отметка: источник — скриншот сцены, рамка — рамка отметки, 600 %; изображение встаёт в слот", () => {
    const s = exampleFull();
    const place = sceneOf(s, D, "form")!.fields!.find((p) => p.field === "urgent")!;
    const t = { kind: "mark", device: D, scene: "form", field: "urgent", state: "checked" } as const;
    const src = fragmentSource(s, t)!;
    const mf = markFrame(place, undefined)!;
    expect(src.media.id).toBe("form");
    expect(src.frame).toEqual(mf);
    expect(src.markSize).toEqual({ w: mf.w, h: mf.h });
    expect(src.zoom).toBe(MARK_ZOOM);
    const r = placeFragment(s, t, { ...shot, w: mf.w, h: mf.h }, src.frame)!;
    expect(sceneOf(r.scenario, D, "form")!.fields!.find((p) => p.field === "urgent")!.marks).toEqual({ checked: r.media });
  });

  it("отметка снимается, пустые `marks` не остаются", () => {
    const s = exampleFull();
    const a = setMarkImage(s, D, "form", "urgent", "unchecked", "form")!;
    expect(sceneOf(a, D, "form")!.fields!.find((p) => p.field === "urgent")!.marks).toEqual({ unchecked: "form" });
    const b = setMarkImage(a, D, "form", "urgent", "unchecked", undefined)!;
    expect(sceneOf(b, D, "form")!.fields!.find((p) => p.field === "urgent")!.marks).toBeUndefined();
    expect(setMarkImage(b, D, "form", "urgent", "unchecked", undefined)).toBeNull();
    expect(setMarkImage(s, D, "form", "urgent", "checked", "no-such")).toBeNull();
  });

  it("нет источника — окну нечего показать", () => {
    const s = exampleFull();
    expect(fragmentSource(s, { kind: "media", media: "no-such" })).toBeNull();
    expect(fragmentSource(s, { kind: "list", device: D, scene: "home", field: "exec" })).toBeNull();
  });
});
