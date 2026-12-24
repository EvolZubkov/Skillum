/**
 * @module features/sim-editor/__tests__/minimap
 * @description The model of the minimap of the map (card 10.11, PLAN_sim_minimap.md, task 1): the frame of the visible
 * area from the view `{ scale, x, y }`, clipped by the map and pressed to its edge when the view is off it; a point of
 * the minimap under the pointer; moving the view by a click and by dragging the frame, the scale untouched; the size of
 * the minimap under its height limit; its corner — up when the legend and the minimap do not fit side by side (card 10.38).
 */
import { describe, expect, it } from "vitest";
import { centerOn, dragView, minimapFrame, minimapOnTop, minimapPoint, minimapSize, MINIMAP_MAX_H, MINIMAP_W } from "../map/minimap";

const MAP = { w: 2000, h: 1000 };
const BOX = { w: 800, h: 500 };

describe("рамка видимой области", () => {
  it("при 100 % — часть карты от сдвига вида", () => {
    expect(minimapFrame({ scale: 1, x: -300, y: -100 }, BOX, MAP)).toEqual({ x: 300, y: 100, w: 800, h: 500 });
  });

  it("масштаб делит размер поля и сдвиг", () => {
    expect(minimapFrame({ scale: 2, x: -400, y: -200 }, BOX, MAP)).toEqual({ x: 200, y: 100, w: 400, h: 250 });
  });

  it("при «Вписать» видимая область больше карты — рамка равна карте", () => {
    expect(minimapFrame({ scale: 0.3, x: 100, y: 50 }, BOX, MAP)).toEqual({ x: 0, y: 0, w: 2000, h: 1000 });
  });

  it("вид частью за краем — рамка обрезана по карте", () => {
    expect(minimapFrame({ scale: 1, x: 200, y: 0 }, BOX, MAP)).toEqual({ x: 0, y: 0, w: 600, h: 500 });
    expect(minimapFrame({ scale: 1, x: -1600, y: -700 }, BOX, MAP)).toEqual({ x: 1600, y: 700, w: 400, h: 300 });
  });

  it("вид целиком за краем — рамка прижата к ближайшему краю и видна", () => {
    const right = minimapFrame({ scale: 1, x: -3000, y: 0 }, BOX, MAP);
    expect(right.x + right.w).toBe(2000);
    expect(right.w).toBeGreaterThan(0);
    const top = minimapFrame({ scale: 1, x: 0, y: 900 }, BOX, MAP);
    expect(top.y).toBe(0);
    expect(top.h).toBeGreaterThan(0);
  });
});

describe("перенос вида", () => {
  it("клик ставит точку карты в центр поля, масштаб тот же", () => {
    expect(centerOn({ x: 1000, y: 500 }, { scale: 1, x: 0, y: 0 }, BOX)).toEqual({ scale: 1, x: -600, y: -250 });
    expect(centerOn({ x: 1000, y: 500 }, { scale: 0.5, x: 7, y: 9 }, BOX)).toEqual({ scale: 0.5, x: -100, y: 0 });
  });

  it("перетаскивание рамки сдвигает вид на путь указателя в единицах карты, масштаб тот же", () => {
    const v = dragView({ scale: 2, x: -100, y: -40 }, { x: 300, y: 200 }, { x: 350, y: 180 });
    expect(v).toEqual({ scale: 2, x: -200, y: 0 });
  });
});

describe("точка миникарты", () => {
  it("широкая карта: указатель переводится в координаты карты", () => {
    const rect = { left: 10, top: 20, width: 200, height: 100 };
    expect(minimapPoint({ x: 110, y: 70 }, rect, MAP)).toEqual({ x: 1000, y: 500 });
    expect(minimapPoint({ x: 10, y: 20 }, rect, MAP)).toEqual({ x: 0, y: 0 });
  });

  it("поле миникарты шире пропорции карты: поля по бокам не сдвигают точку", () => {
    const rect = { left: 0, top: 0, width: 300, height: 100 };
    // The map fits 200 × 100, centred: 50 px empty at each side.
    expect(minimapPoint({ x: 150, y: 50 }, rect, MAP)).toEqual({ x: 1000, y: 500 });
    expect(minimapPoint({ x: 50, y: 0 }, rect, MAP)).toEqual({ x: 0, y: 0 });
  });
});

describe("размер миникарты", () => {
  it("широкая карта — полная ширина, высота по пропорции", () => {
    expect(minimapSize(MAP)).toEqual({ w: MINIMAP_W, h: MINIMAP_W / 2, tall: false });
  });

  it("высокая карта — высота под пределом, ширина меньше", () => {
    const s = minimapSize({ w: 1000, h: 2000 });
    expect(s.h).toBe(MINIMAP_MAX_H);
    expect(s.w).toBe(MINIMAP_MAX_H / 2);
    expect(s.tall).toBe(true);
  });
});

describe("угол миникарты (10.38)", () => {
  it("легенда и миникарта помещаются рядом — внизу, нет — вверху", () => {
    // The cards reach 8 px past both edges of the field and keep 16 px between them: they fit when their widths do.
    expect(minimapOnTop(442, 240, 728)).toBe(false);
    expect(minimapOnTop(442, 240, 682)).toBe(false);
    expect(minimapOnTop(442, 240, 681)).toBe(true);
    expect(minimapOnTop(442, 240, 472)).toBe(true);
  });

  it("поле ещё не измерено — внизу", () => {
    expect(minimapOnTop(442, 240, 0)).toBe(false);
  });
});
