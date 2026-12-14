/**
 * @module tests/sim-recolor
 * @description Recolouring of a highlighted item over plain pixel arrays (`shared/sim/recolor`;
 * PLAN_sim_e6_model.md, task 7): within the tolerance a pixel is recoloured, outside it stays; an edge
 * pixel between the two source colours lands at the same point between the new ones.
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_TOLERANCE, parseColor, recolorPixels } from "@shared/sim/recolor";

/** RGBA bytes of the given pixels, opaque unless an alpha is given. */
const pixels = (...px: number[][]): number[] => px.flatMap(([r, g, b, a = 255]) => [r, g, b, a]);

describe("цвета", () => {
  it("#RGB и #RRGGBB читаются, прочее — нет", () => {
    expect(parseColor("#fff")).toEqual([255, 255, 255]);
    expect(parseColor("#2563EB")).toEqual([37, 99, 235]);
    expect(parseColor("blue")).toBeNull();
    expect(parseColor("#12345")).toBeNull();
  });
});

describe("одна пара", () => {
  it("в допуске — перекрашено, вне — нетронуто, прозрачное и альфа не трогаются", () => {
    const data = pixels([255, 255, 255], [240, 240, 240], [200, 30, 30], [255, 255, 255, 0], [250, 250, 250, 128]);
    const changed = recolorPixels(data, [{ from: "#FFFFFF", to: "#2563EB" }]);
    expect(changed).toBe(3);
    expect(data).toEqual(pixels([37, 99, 235], [37, 99, 235], [200, 30, 30], [255, 255, 255, 0], [37, 99, 235, 128]));
  });

  it("граница допуска: ровно на расстоянии — перекрашено, дальше — нет", () => {
    const near = pixels([255 - DEFAULT_TOLERANCE, 255, 255]);
    const far = pixels([255 - DEFAULT_TOLERANCE - 1, 255, 255]);
    expect(recolorPixels(near, [{ from: "#FFFFFF", to: "#000000" }])).toBe(1);
    expect(recolorPixels(far, [{ from: "#FFFFFF", to: "#000000" }])).toBe(0);
    expect(recolorPixels(pixels([250, 250, 250]), [{ from: "#FFFFFF", to: "#000000" }], 4)).toBe(0);
  });
});

describe("две пары: фон и текст", () => {
  const pairs = [{ from: "#FFFFFF", to: "#2563EB" }, { from: "#000000", to: "#FFFFFF" }];

  it("фон и текст получают свои новые цвета", () => {
    const data = pixels([255, 255, 255], [0, 0, 0]);
    recolorPixels(data, pairs);
    expect(data).toEqual(pixels([37, 99, 235], [255, 255, 255]));
  });

  it("край буквы посередине — посередине между новыми цветами", () => {
    const data = pixels([128, 128, 128]);
    recolorPixels(data, pairs);
    // t = 128/255 of the way from white to black → the same share from blue to white.
    const t = 127 / 255;
    expect(data).toEqual(pixels([Math.round(37 + t * 218), Math.round(99 + t * 156), Math.round(235 + t * 20)]));
  });

  it("цветной значок далеко от серого отрезка — нетронут", () => {
    const data = pixels([220, 40, 40], [40, 160, 60]);
    expect(recolorPixels(data, pairs)).toBe(0);
    expect(data).toEqual(pixels([220, 40, 40], [40, 160, 60]));
  });

  it("третья пара не действует; нечитаемый цвет — ничего не перекрашено", () => {
    const data = pixels([255, 0, 0]);
    expect(recolorPixels(data, [...pairs, { from: "#FF0000", to: "#00FF00" }])).toBe(0);
    expect(recolorPixels(pixels([255, 255, 255]), [{ from: "white", to: "#000000" }])).toBe(0);
    expect(recolorPixels(pixels([255, 255, 255]), [])).toBe(0);
  });

  it("работает и над Uint8ClampedArray", () => {
    const data = new Uint8ClampedArray(pixels([0, 0, 0]));
    recolorPixels(data, pairs);
    expect([...data]).toEqual(pixels([255, 255, 255]));
  });
});
