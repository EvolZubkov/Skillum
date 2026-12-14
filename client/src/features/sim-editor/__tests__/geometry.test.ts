/**
 * @module features/sim-editor/__tests__/geometry
 * @description Geometry of canvas edits (plan Э3, task 1, decision Э3-2): frames, polygon vertices, hit tests and
 * the view transform of the scene.
 */
import { describe, it, expect } from "vitest";
import {
  MIN_SIZE, ZOOM_MIN, ZOOM_MAX, axisLock, moveBox, resizeBox, boxHandles, normalizedBox, boxesIntersect,
  movePoints, movePoint, insertVertex, removeVertex, edgeMidpoint, hitVertex, hitEdge, hitMidpoint, polygonError,
  toScene, toScreen, zoomAt, fitView, nextZoom, nudgeStep,
} from "../canvas/geometry";
import type { Point } from "@shared/sim/geometry";

const PENTAGON: Point[] = [[365, 330], [1882, 330], [1882, 560], [1100, 700], [365, 700]];

describe("рамка", () => {
  it("сдвиг округляет до пикселя", () => {
    expect(moveBox({ x: 29, y: 150, w: 211, h: 60 }, 10.4, -0.6)).toEqual({ x: 39, y: 149, w: 211, h: 60 });
  });

  it("маркер угла тянет две стороны, противоположный угол стоит", () => {
    expect(resizeBox({ x: 10, y: 10, w: 100, h: 50 }, "se", 20, 10)).toEqual({ x: 10, y: 10, w: 120, h: 60 });
    expect(resizeBox({ x: 10, y: 10, w: 100, h: 50 }, "nw", 20, 10)).toEqual({ x: 30, y: 20, w: 80, h: 40 });
  });

  it("маркер стороны тянет одну сторону", () => {
    expect(resizeBox({ x: 10, y: 10, w: 100, h: 50 }, "e", 15, 99)).toEqual({ x: 10, y: 10, w: 115, h: 50 });
    expect(resizeBox({ x: 10, y: 10, w: 100, h: 50 }, "n", 99, -5)).toEqual({ x: 10, y: 5, w: 100, h: 55 });
  });

  it("меньше наименьшего размера рамка не становится и не выворачивается", () => {
    const b = resizeBox({ x: 10, y: 10, w: 100, h: 50 }, "w", 500, 0);
    expect(b).toEqual({ x: 110 - MIN_SIZE, y: 10, w: MIN_SIZE, h: 50 });
    expect(resizeBox({ x: 10, y: 10, w: 100, h: 50 }, "s", 0, -500).h).toBe(MIN_SIZE);
  });

  it("восемь маркеров: углы и середины сторон", () => {
    const h = boxHandles({ x: 0, y: 0, w: 100, h: 40 });
    expect(h.map((x) => x.handle)).toEqual(["nw", "n", "ne", "e", "se", "s", "sw", "w"]);
    expect(h.find((x) => x.handle === "se")).toMatchObject({ x: 100, y: 40 });
    expect(h.find((x) => x.handle === "w")).toMatchObject({ x: 0, y: 20 });
  });

  it("рамка выделения из двух точек в любом порядке и пересечение рамок", () => {
    expect(normalizedBox([50, 80], [10, 20])).toEqual({ x: 10, y: 20, w: 40, h: 60 });
    expect(boxesIntersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 5, h: 5 })).toBe(true);
    expect(boxesIntersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 11, y: 0, w: 5, h: 5 })).toBe(false);
  });
});

describe("Shift держит ось (решение 80)", () => {
  it("оставляет ось, вдоль которой указатель ушёл дальше", () => {
    expect(axisLock(30, -12)).toEqual([30, 0]);
    expect(axisLock(5, -12)).toEqual([0, -12]);
  });
});

describe("стрелки (решение 73)", () => {
  it("1 px, с Shift — 10 px", () => {
    expect(nudgeStep("ArrowLeft", false)).toEqual([-1, 0]);
    expect(nudgeStep("ArrowDown", true)).toEqual([0, 10]);
    expect(nudgeStep("Enter", false)).toBeNull();
  });
});

describe("многоугольник", () => {
  it("сдвиг целиком и одной вершины", () => {
    expect(movePoints([[0, 0], [10, 0], [0, 10]], 5, -2)).toEqual([[5, -2], [15, -2], [5, 8]]);
    const moved = movePoint(PENTAGON, 3, 1260.4, 723.6);
    expect(moved[3]).toEqual([1260, 724]);
    expect(moved[2]).toEqual(PENTAGON[2]);
    expect(PENTAGON[3]).toEqual([1100, 700]);
  });

  it("вершина в сторону встаёт после её начала, следующие сдвигаются (4.14)", () => {
    const p = insertVertex(PENTAGON, 0, [870, 330]);
    expect(p).toHaveLength(6);
    expect(p[1]).toEqual([870, 330]);
    expect(p[2]).toEqual([1882, 330]);
  });

  it("сторона последней вершины замыкается на первую", () => {
    expect(edgeMidpoint(PENTAGON, 4)).toEqual([365, 515]);
    expect(insertVertex(PENTAGON, 4, [365, 600])[5]).toEqual([365, 600]);
  });

  it("убрать вершину можно, пока их больше трёх (4.9)", () => {
    expect(removeVertex(PENTAGON, 4)).toHaveLength(4);
    expect(removeVertex([[0, 0], [10, 0], [0, 10]], 1)).toBeNull();
  });

  it("попадание по вершине, по маркеру середины и по стороне с точкой проекции", () => {
    expect(hitVertex(PENTAGON, 1884, 332, 6)).toBe(1);
    expect(hitVertex(PENTAGON, 1000, 1000, 6)).toBe(-1);
    expect(hitMidpoint(PENTAGON, 1124, 331, 6)).toBe(0);
    expect(hitEdge(PENTAGON, 870, 333, 6)).toEqual({ edge: 0, point: [870, 330] });
    expect(hitEdge(PENTAGON, 870, 400, 6)).toBeNull();
  });

  it("ошибка контура — та же, что у проверок сценария (решение 17)", () => {
    expect(polygonError(PENTAGON)).toBeNull();
    expect(polygonError([[0, 0], [10, 0], [20, 0]])).toBe("вершины лежат на одной прямой");
    expect(polygonError([[0, 0], [10, 10], [10, 0], [0, 10]])).toBe("стороны пересекаются");
  });
});

describe("вид холста", () => {
  const view = { scale: 0.5, panX: 40, panY: 20 };

  it("перевод указателя в координаты сцены и обратно", () => {
    expect(toScene(view, 140, 70)).toEqual([200, 100]);
    expect(toScreen(view, 200, 100)).toEqual([140, 70]);
  });

  it("масштаб вокруг указателя: точка под ним остаётся на месте", () => {
    const next = zoomAt(view, 1, 140, 70);
    expect(next.scale).toBe(1);
    expect(toScreen(next, 200, 100)).toEqual([140, 70]);
  });

  it("масштаб не выходит за 25–400 %", () => {
    expect(zoomAt(view, 10, 0, 0).scale).toBe(ZOOM_MAX);
    expect(zoomAt(view, 0.01, 0, 0).scale).toBe(ZOOM_MIN);
  });

  it("«Вписать в окно» — сцена целиком и по центру", () => {
    const v = fitView({ w: 1920, h: 1200 }, { w: 1000, h: 800 }, 20);
    expect(v.scale).toBeCloseTo(960 / 1920);
    expect(v.panX).toBeCloseTo(20);
    expect(v.panY).toBeCloseTo((800 - 1200 * v.scale) / 2);
  });

  it("шаги Ctrl+«+» и Ctrl+«−»", () => {
    expect(nextZoom(0.62, 1)).toBe(0.67);
    expect(nextZoom(0.62, -1)).toBe(0.5);
    expect(nextZoom(4, 1)).toBe(4);
    expect(nextZoom(0.25, -1)).toBe(0.25);
  });
});
